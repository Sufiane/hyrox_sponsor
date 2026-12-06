# HYR-66: Pin the bidder card at the first close-charge attempt - Design Spec

Status: DRAFT 2026-12-06. Linear: HYR-66 (branch `hyr-66`).
Plan: `docs/plans/2026-12-06-hyr-66-pin-close-charge-card-plan.md`.
Depends on: HYR-12 (settlement, `close-charge:<bidId>` idempotency key; spec section 8 names this fix), HYR-69 (runner-up fallback). Blocks: none. Closes the HYR-12 section 8 risk "card changed between fresh-charge attempts".

## 1. Context (what exists)

- HYR-12 settlement: `SettleAuctionsUsecase` (`src/auctions/usecases/settle-auctions/`) claims `CLOSED + PAYMENT_PENDING` auctions with a 5-minute lease, captures the winner hold or charges the saved card fresh, and writes `CAPTURED` / `FAILED` escrow rows atomically with the outcome transition. Any throw defers the auction to the next tick; there is no attempt cap.
- Fresh charge goes through `StripeAdapter.chargeSavedCard` (`src/stripe/stripe.adapter.ts`) with idempotency key `close-charge:<bidId>` (line 327). The card used is read live from the bidder at charge time: `bidder.default_payment_method_id` via `SettleAuctionsUsecaseDb.loadSettlement` (`savedCard()`), one branded `SavedCard { customerId, paymentMethodId }`.
- The bidder can change their saved card at any time (HYR-59/HYR-61 setup flow sets a new `default_payment_method_id`). If the card changes between two settlement attempts of the same bid, the retry reuses `close-charge:<bidId>` with a different `payment_method`; Stripe rejects it with an idempotency error (`StripeIdempotencyError`, mapped to `StripeRejectedError` by `toDomainError`). The usecase catches it in `submitCharge`, logs it distinctly, and rethrows: the auction stays `PAYMENT_PENDING`, defers every tick forever, and only the HYR-25 alert on old `PAYMENT_PENDING` rows catches it.
- Putting the card id in the key is forbidden: it drops double-charge protection (a lost response followed by a retry with a new key charges twice).
- HYR-69 fallback: `handOver` flips the failed `WON` bid to `PAYMENT_FAILED`, promotes a `LOST` bid to `WON`, resets `settlementAttempts` to 0, and settles the new winner under its own `close-charge:<newBidId>` key. No identifier is shared between the two bids' charges.

## 2. Scope

In:

1. Persist the payment method used at the first close-charge attempt of each bid, before the Stripe call.
2. Reuse the pinned payment method on every retry of that bid, even if the bidder's saved card changed or the default was removed.
3. Migration + schema column, `SettleAuctionsUsecaseDb` load/pin queries, usecase charge-target selection, tests. Logging for pin and pinned reuse.

Out (section 9): backfill of pre-deploy stuck auctions, freeing the key for a new card after a genuine failure (per-attempt keys, HYR-12 follow-up 4), SCA recovery on the pinned card, notification changes, any HTTP endpoint or UI.

## 3. Decisions

### D1: where to persist the pinned card

| Option | What happens | Verdict |
|---|---|---|
| (a) Column on `bids`: `close_charge_payment_method_id` (RECOMMENDED) | The idempotency key is per-bid, so the pin lives on the same row. `loadSettlement` already selects the `WON` bid. `handOver` needs no change: the promoted bid's pin is NULL and pins on its own first charge; the failed bid's pin is inert audit trail. | YES |
| (b) Column on `auctions` | Auction state for a per-bid charge. `handOver` must clear it when the winner changes, or the runner-up can be charged on the first payer's card. | REJECTED: wrong granularity, needs a reset path (b) forgets to clear |
| (c) Column on `bidders` | Bidder-level "settlement card", shared across every open auction of that bidder. One auction's pin would leak into another auction's charge. | REJECTED: background is wrong; a bidder with two pending auctions pins once |
| (d) Escrow row / new table | Escrow rows only exist after a PaymentIntent is created; the pin must exist *before* the first Stripe call (a declined charge without a PI writes no row). A new table is a second source for state the bid row already carries. | REJECTED: too late, too heavy |

### D2: pin before the Stripe call, not after

`pinCloseChargeCard` commits before `chargeSavedCard` is invoked. If the charge succeeds and the process crashes before `markPaid`, the next attempt reuses the same card the key was created with. If the pin were written after a successful charge, a crash in between leaves a Stripe charge under card A with no pin; a card change then conflicts on retry. Pin-first closes that window completely. If the pin write throws (DB down), the usecase defers *without* calling Stripe, so no unpinned charge can exist.

### D3: the pin write is a compare-and-set that returns the effective pin

`pinCloseChargeCard(bidId, paymentMethodId)` runs `updateMany({ where: { id: bidId, closeChargePaymentMethodId: null }, data: { closeChargePaymentMethodId: paymentMethodId } })`. Count 1: this caller pinned, use the input. Count 0: someone already pinned (stale-lease double claim, where the 5-minute lease expired during a slow Stripe call); re-read the row and return the stored pin. The usecase charges with the *returned* pin, never with its own input after a lost CAS. Under the lease, count 0 is unreachable in practice; the re-read exists so the invariant "key and card always match" holds even then.

### D4: pinned card wins over the live saved card, including when the default was removed

`loadSettlement` returns both `card` (live `default_payment_method_id`, as today) and `pinnedCard` (`SavedCard | null`, built from `bidder.stripe_customer_id` + the bid's pinned payment method; null when either is missing). Charge-target selection:

1. `pinnedCard` set: charge it, ignore the live card entirely. This covers "card changed" and "default removed but the pinned card still attached in Stripe".
2. `pinnedCard` null, `card` set: pin `card.paymentMethodId`, charge with the returned pin.
3. Both null: existing "no saved card" failure path.

The customer id is not pinned (D5); `stripe_customer_id` is unique on `bidders` and set once at customer creation (`bidder-customer:<bidderId>` idempotency, HYR-58/HYR-64), nothing in the codebase rewrites it.

### D5: a pinned card that Stripe now refuses declines, it does not defer

If the pinned payment method was detached or deleted in Stripe, `chargeSavedCard` returns `payment_method_unusable`, which the usecase already treats as a terminal decline (fallback / `PAYMENT_FAILED`). That is correct: the idempotency key can never be reused with a different card, so a deferred retry could only spin forever. Same for a card decline on the pinned card.

### D6: the idempotency key stays `close-charge:<bidId>`

No card material in the key. The pin makes the key and the card agree by construction; the key itself never changes. Adapter and gateway are untouched.

### D7: `StripeRejectedError` on the close charge becomes an invariant alarm

With pinning, a `StripeRejectedError` from `chargeSavedCard` should be unreachable (same key, same card, same amount every attempt). `submitCharge` keeps its distinct `error` log but rewords it: a hit now means either the pre-deploy window (section 6) or a pin bug, not a normal bidder action. No retry-semantics change: it still defers.

## 4. Design

### 4.1 Flow (delta vs HYR-12)

```
chargeSavedCard(settlement, winner)
  if settlement.pinnedCard:   -> charge pinned, ignore live card
  elif settlement.card == null: -> no-card failure (unchanged)
  else:
    pinned = db.pinCloseChargeCard(winner.bidId, settlement.card.paymentMethodId)
    log pin
    -> charge { customerId: settlement.card.customerId, paymentMethodId: pinned }
```

Everything else (capture path, stale-hold release, `markPaid`, `markPaymentFailed`, fallback) is unchanged.

### 4.2 Schema and migration

```prisma
model Bid {
  // ...
  closeChargePaymentMethodId String? @map("close_charge_payment_method_id")
}
```

Migration `20261206140000_add_bid_close_charge_pin`:

```sql
ALTER TABLE bids ADD COLUMN close_charge_payment_method_id TEXT;
```

Nullable, no default, no index (only ever read/written by bid primary key inside `loadSettlement` and the pin CAS), no foreign key (Stripe id, same as `bidders.default_payment_method_id`). Prisma migration generated with `prisma migrate dev`; column nullable so the migration is safe to apply before or after the code deploy, and no backfill (section 6 covers the in-flight edge).

### 4.3 `SettleAuctionsUsecaseDb` (only file importing Prisma)

- `settlementSelect`: add `closeChargePaymentMethodId: true` to the bids select.
- `Settlement` type: add `pinnedCard: SavedCard | null`.
- `pinnedCard(bid, bidder)` helper next to `savedCard()`: returns `{ customerId, paymentMethodId }` branded through `stripeCustomerId()` / `stripePaymentMethodId()` when both `bidder.stripeCustomerId` and `bid.closeChargePaymentMethodId` are non-null, else null. `loadSettlement` populates it from the `WON` bid.
- New method, explicit return type:

```ts
async pinCloseChargeCard(bidId: BidId, paymentMethodId: StripePaymentMethodId): Promise<StripePaymentMethodId>
```

`updateMany` CAS as in D3; on count 0, `findUnique({ where: { id: bidId }, select: { closeChargePaymentMethodId: true } })` and return `stripePaymentMethodId(row.closeChargePaymentMethodId)`. A missing row or null pin after a lost CAS is a data anomaly: throw `InvalidValueError('bid_not_found')` (snake_case code, per convention). No other db method changes. `claim`, `markPaid`, `markPaymentFailed`, `handOver`, fallback queries: untouched.

### 4.4 `SettleAuctionsUsecase`

`chargeSavedCard` rewritten per 4.1; `submitCharge(settlement, winner, card: SavedCard)` signature unchanged, still wraps `StripeRejectedError` with the reworded alarm log (D7). The `Settlement` fixtures in `settle-auctions.usecase.spec.ts` gain `pinnedCard: null` in the default `settlement()` helper.

Logging (never brand/last4; the `pm_` id itself logs like other Stripe ids already do):

- `log` at pin time: auction, bid, pinned payment method id.
- `warn` when charging a pinned card that differs from the bidder's current default (explains why money moves on a card the bidder no longer sees as saved): auction, bid, pinned id, current default id.
- D7 reworded `error` in `submitCharge`.

### 4.5 Gateway and adapter

Unchanged. `ChargeSavedCardInput` already carries `paymentMethodId`, so no port change; the adapter spec asserting `idempotencyKey: 'close-charge:bid-1'` stays valid and should keep passing unmodified.

### 4.6 Contract for dependents

- HYR-69 fallback: unchanged behavior; each bid's pin is independent. A runner-up's first charge pins the runner-up's then-current default. The failed bid keeps its pin (harmless, never recharged).
- HYR-25 monitoring: the "idempotency conflict" `error` log becomes a rare invariant alarm; the `PAYMENT_PENDING` age alert remains the catch-all for anything else stuck.
- Webhooks / HYR-14: untouched; `CAPTURED` rows still carry the charge's PI.

## 5. Testing

- `settle-auctions.usecase.db.spec.ts` (mocked Prisma): pin query shape (`updateMany` with `closeChargePaymentMethodId: null` predicate and the branded id); count-0 path issues `findUnique` and returns the stored pin; `loadSettlement` selects the pin column and builds `pinnedCard` (both non-null, pin-only-null, customer-null cases); `InvalidValueError('bid_not_found')` when the re-read finds nothing.
- `settle-auctions.usecase.db.int.spec.ts` (throwaway Postgres): pin persists across reads; second pin does not overwrite; `loadSettlement` returns `pinnedCard` for the `WON` bid; concurrent pins settle on one value.
- `settle-auctions.usecase.spec.ts` (mocked db/gateway, nested `describe('when ...')`):
  - unpinned + live card: calls pin with the live card before charging, charges with the pinned id.
  - pinned + bidder default changed: charges the pinned id, never pins, never uses the live card.
  - pinned + live card missing (default removed): still charges the pinned card.
  - pinned card `payment_method_unusable` / declined: existing failure path (fallback called), no pin call.
  - pin throws: deferred, `chargeSavedCard` never called.
  - pin CAS returns a different stored pin: charges the returned pin, not the input.
- `close-then-settle.int.spec.ts` (fake gateway): add a case where the first charge attempt throws a transient error, the bidder's default changes, and the retry charges the original pinned card and ends `AWAITING_PROOF` with `CAPTURED`. Fake gateway records the `paymentMethodId` per call; assert both attempts used the original card.
- Adapter spec: no change; existing `close-charge:<bidId>` assertions must pass unmodified (proves the key is untouched).

## 6. Deploy

Migration before code is safe either way (column nullable, unused by old code). No env vars, no new dependency, no webhook change. Turning the scheduler off stops settlement as before.

Backfill: none possible or needed for new attempts. In-flight edge: an auction that already hit Stripe under card A before this deploy, whose bidder switched to card B before the deploy, pins B on its next attempt and still conflicts (the Stripe-side key is bound to A). Clearing the pin cannot fix it. The HYR-25 alert covers it; manual recovery is re-issuing with card A from the Stripe dashboard or deleting the stuck key's charge state by hand (documented in the ticket, not automated).

## 7. Size and split

Estimated ~500 changed lines including tests (docs excluded). Backend only, one actor (system job acting on bidder payments). Under the ~800 cap, so one PR; a two-PR split (data then usecase) mirrors HYR-12 if preferred:

| PR | Content | Est. lines | Depends on |
|---|---|---|---|
| docs | this spec + plan | docs only | none |
| data | migration + schema, `pinCloseChargeCard`, `loadSettlement` pin, db unit spec + int spec | ~250 | none |
| usecase | charge-target selection, pin/reuse logs, usecase spec, close-then-settle int case | ~250 | data |

No frontend. Second PR merged alone changes no behavior (pin written, never read); first also behavior-neutral.

## 8. Risks accepted

- Pinned card detached/deleted in Stripe between attempts: terminal decline (D5) instead of an infinite deferral. The bidder is notified through the existing settlement notification path; no new signal.
- The pre-deploy window in section 6: one class of already-stuck auctions stays stuck until manual recovery. Narrow (requires a card change inside a 5-minute retry window landing across the deploy) and alerted on.
- Pin written, then the charge never happens (crash after pin, before Stripe): the next attempt reuses the pinned card. Harmless because Stripe never saw the key, so any card would have worked; determinism here is a feature, not a cost.
- The pin retains a Stripe payment method id on the bid row after settlement. Same sensitivity class as `bidders.default_payment_method_id`, already stored.

## 9. Follow-ups (own tickets)

1. Freeing the key for a new card after terminal declines (per-attempt keys), HYR-12 follow-up 4; pinning is compatible (each attempt key would pin afresh under explicit usecase control).
2. Manual-recovery runbook for pre-deploy stuck auctions (section 6), if any surface.
3. Pinned-card SCA flow merges with HYR-70 recovery (the recovery intent already carries its payment method).
