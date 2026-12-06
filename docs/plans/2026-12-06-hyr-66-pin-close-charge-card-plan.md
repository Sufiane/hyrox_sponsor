# HYR-66: Pin the bidder card at the first close-charge attempt - Implementation Plan

Spec: `docs/specs/2026-12-06-hyr-66-pin-close-charge-card-design.md`. Linear: HYR-66 (branch `hyr-66`).
Goal: record the payment method of the first close-charge attempt per bid and reuse it on every retry, so the deterministic idempotency key `close-charge:<bidId>` (`src/stripe/stripe.adapter.ts:327`) never pairs with a different card.

Conventions (from repo standing rules): hexagonal split (only `*.db.ts` imports Prisma), explicit return types on every backend function, branded types cast at db/adapter boundaries, snake_case error codes, no barrel files, no new public API. Two PRs: data, then usecase. Verify with `npm run verify:fast` plus `npm run test:integration`.

## PR 1: data (migration, schema, db pin, db specs)

### 1.1 Schema + migration

1. Add to `prisma/schema.prisma`, `model Bid` (after `fallbackConsentVersion`, before the relations):
   `closeChargePaymentMethodId String? @map("close_charge_payment_method_id")`
2. `npx prisma migrate dev --name add_bid_close_charge_pin` (generates `prisma/migrations/20261206140000_add_bid_close_charge_pin/migration.sql` with `ALTER TABLE bids ADD COLUMN close_charge_payment_method_id TEXT;`). Nullable, no index, no FK. No backfill.

Files: `prisma/schema.prisma`, `prisma/migrations/20261206140000_add_bid_close_charge_pin/migration.sql`.

### 1.2 `SettleAuctionsUsecaseDb` (`src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts`)

1. `settlementSelect` bids select: add `closeChargePaymentMethodId: true`.
2. `Settlement` type: add `pinnedCard: SavedCard | null` after `card`.
3. Add helper next to `savedCard()`:
   - `pinnedCard(bid, bidder): SavedCard | null` — needs the bid's pinned column plus the bidder row; return `{ customerId: stripeCustomerId(...), paymentMethodId: stripePaymentMethodId(...) }` when both non-null, else null.
   - `loadSettlement`: populate `pinnedCard` from the `WON` bid (`pinnedCard(won, won.bidder)`), null when there is no winner.
4. New method with explicit return type:

```ts
async pinCloseChargeCard(bidId: BidId, paymentMethodId: StripePaymentMethodId): Promise<StripePaymentMethodId>
```

   - `updateMany({ where: { id: bidId, closeChargePaymentMethodId: null }, data: { closeChargePaymentMethodId: paymentMethodId } })`; count 1 returns the input.
   - Count 0: `findUnique` the pin; return `stripePaymentMethodId(row.closeChargePaymentMethodId)`. Row missing or pin still null: `throw new InvalidValueError('bid_not_found')`. Import `InvalidValueError` from `../../../common/domain-error` (check the existing import path used in this file; add if absent).
5. Touch nothing else: `claim`, `markPaid`, `markPaymentFailed`, `handOver`, fallback queries unchanged.

### 1.3 Db unit spec (`src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts`)

- Pin query shape: `updateMany` carries the `closeChargePaymentMethodId: null` predicate and writes the branded id; resolves the input on count 1.
- Count 0: issues `findUnique`, returns the stored pinned value.
- Count 0 + row missing / pin null: throws `InvalidValueError('bid_not_found')`.
- `loadSettlement`: selects the pin column; `pinnedCard` built when both customer and pin non-null; null when pin null, customer null, or no winner.

### 1.4 Db integration spec (`src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.int.spec.ts`)

- Pin persists and reads back through `loadSettlement` as `pinnedCard`.
- Second pin does not overwrite the first.
- Two concurrent pins settle on a single value.
- Column nullable on rows that never attempted a close charge (existing fixtures cover this; assert `pinnedCard` null there).

Verify: `npm run test:integration -- settle-auctions.usecase.db.int` (check the file name matches the vitest integration config filter style used in this repo), `npm run test:integration`, `npm run verify:fast`.

## PR 2: usecase (charge-target selection, logs, usecase spec, close-then-settle int)

### 2.1 `SettleAuctionsUsecase` (`src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts`)

Rewrite `chargeSavedCard(settlement, winner)` per spec 4.1, reusing existing structure (no new method names beyond what exists; `submitCharge` signature `card: NonNullable<Settlement['card']>` stays valid since `pinnedCard` is the same `SavedCard` type):

1. If `settlement.pinnedCard !== null`: `warn` log when the pinned id differs from the live `settlement.card?.paymentMethodId` (auction, bid, pinned id, current default id); call `submitCharge` with `pinnedCard`; rest of the outcome handling unchanged.
2. Else if `settlement.card === null`: existing no-card `warn` + `failed` return, unchanged.
3. Else: `const pinned = await this.db.pinCloseChargeCard(winner.bidId, settlement.card.paymentMethodId)`; `log` pin (auction, bid, pinned id); `submitCharge` with `{ customerId: settlement.card.customerId, paymentMethodId: pinned }`.
4. `submitCharge` catch: reword the `StripeRejectedError` `error` log per spec D7 (invariant alarm, mentions pre-deploy window and pin invariant instead of "card changed since an earlier attempt"). Rethrow unchanged.
5. Explicit return types preserved (`chargeSavedCard(...): Promise<Collection>`).

### 2.2 Usecase spec (`src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`)

- Default `settlement()` fixture: add `pinnedCard: null`.
- Nested describes:
  - `when the bid is not pinned yet`: pin called with the live card before `chargeSavedCard` (assert call order); charge uses the returned pin; charged outcome unchanged.
  - `when the bid is pinned and the saved card changed`: charge called with the pinned id and never the live card; no pin call.
  - `when the bid is pinned and the saved card was removed`: still charges the pinned card (settlement with `card: null`, `pinnedCard` set).
  - `when the pin write throws`: totals `deferred` +1, `chargeSavedCard` never called.
  - `when the pin cas returns a different stored pin`: charge uses the returned pin, not the input.
  - `when the pinned card declines`: existing failure path (fallback called with the failed charge), no pin call.
- `StripeRejectedError` log reword: update the existing spec asserting the old log line (the `stringContaining('another rejected request')` expectation in the `chargeSavedCard.mockRejectedValue(new StripeRejectedError())` case) to the reworded message.

### 2.3 Close-then-settle integration spec (`src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts`)

Add one case: first close-charge attempt's fake gateway throws a transient error (`StripeUnavailableError`), the bidder's `default_payment_method_id` is changed in the db, the next tick retries and charges the original pinned card, ending `AWAITING_PROOF` with a `CAPTURED` escrow row. The fake gateway records `(bidId, paymentMethodId)` per `chargeSavedCard` call; assert both calls used the original card id and the auction outcome is `AWAITING_PROOF`.

### 2.4 Adapter spec: no edits

Existing assertions on `idempotencyKey: 'close-charge:bid-1'` (`src/stripe/stripe.adapter.spec.ts`) must pass unmodified; run them as the regression proof that the key is untouched.

Verify: `npm test -- settle-auctions`, `npm run test:integration -- close-then-settle`, `npm run verify:fast`.

## Out of scope (confirmed)

No gateway/adapter change, no `handOver`/`findFallbackCandidate` change, no new endpoint or UI, no backfill. Pre-deploy stuck auctions: manual recovery only (spec section 6).

## Docs / follow-ups

- Spec section 9 items remain separate tickets; nothing here besides the two PRs.
- README: no settlement-flow change visible at the documented level (HYR-12 README describes outcomes, not card pinning); update only if the existing settle paragraph mentions the card or idempotency key.
