# HYR-69 Runner-up Fallback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When the winning bidder's payment fails at settlement, charge the next consenting bidder for their own bid, up to 3 payer attempts, then fall back to terminal `PAYMENT_FAILED`.

**Architecture:** Fallback is a state transition inside the existing settle loop. On a payer failure a new `RunnerUpFallback` collaborator asks `SettleAuctionsUsecaseDb` for the next eligible bid and hands over transactionally (`WON -> PAYMENT_FAILED`, candidate `LOST -> WON`, auction stays `PAYMENT_PENDING`). The next tick settles the new `WON` bid with the unchanged `collect()` path. Consent is recorded per bid at placement (`Bid.fallbackConsentVersion`).

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16), `vitest-mock-extended`.

**Spec:** `docs/specs/2026-12-03-hyr-69-runner-up-fallback-design.md` (decisions F1-F10 and open questions in section 9; this plan assumes every "recommended" answer. If the user changes one, stop and re-plan the affected slice).

## Proposed ticket split (stacked / parallel PRs)

| Slice | Layer / actor | Content | Est. lines (with tests) | Depends on |
|---|---|---|---|---|
| 0 | shared + web copy + backend constant, public | ToS Bids clause, `TOS_VERSION` bump | ~50 | none |
| 1 | schema, contract | `BidStatus.PAYMENT_FAILED`, `Bid.fallbackConsentVersion`, partial unique `WON` index, integration test | ~100 | none |
| 2 | backend, bidder | Place bid records consent | ~180 | 1 (column), 0 (version constant) |
| 3 | backend, settlement | Db methods, `RunnerUpFallback`, usecase wiring, notifier takes `bidId`, key shape, tests | ~520 | 1 |
| 4 | backend, notifications | Fallback paid / failed messages and variant by attempt | ~300 | 3 |

Total about 1,150 lines. One PR would exceed the ~800 cap, so five slices. Order: 0 and 1 in parallel; then 2 and 3 in parallel (both only need slice 1); then 4. Slice 0 is the only non-backend slice and is tiny. No web checkbox in this ticket (follow-up, spec section 10). Without that follow-up the feature is dormant: no bid carries consent, so behaviour equals today's terminal failure.

## Global Constraints

- Repo style: explicit return types on every function/method; no single-letter variable names (loop counters `i`/`j`/`k` only); braces and a body on its own line for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; constructor params `private readonly`; no comments unless a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: `*.usecase.ts`, `runner-up-fallback.ts` and `settlement-notifier.ts` MUST NOT import Prisma. Only `*.db.ts` files touch the ORM (`npm run lint:arch`).
- Branded types: ids via `src/common/ids`, money `Cents`, emails `NormalizedEmail`, ToS `TosVersion` (`src/common/tos-version.ts`). Brand only at the db boundary.
- Errors: snake_case codes (`tos_version_mismatch`); readable detail goes to the class `Logger`. Logs carry ids only, never emails or decline codes echoed to users.
- Tests: Vitest, a nested `describe` per condition ("when ..."), short `it` titles stating only the outcome, shared setup in that `describe`'s `beforeEach`.
- Constants (code, not env): `MAX_PAYER_ATTEMPTS = 3`.
- Dependencies: no new npm dependency (exact pins rule moot).
- Commits: Conventional Commits (`type(scope): lowercase imperative`), end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop for `/crit` before committing, unless the user says otherwise. Branch name `hyr-69`; rename before pushing, never after the PR exists.
- Gate per slice: `npm run verify:fast` green; `npm run test:integration` when Postgres is reachable.

---

## Slice 0: ToS wording and version

### Task 1: Bids clause and version bump

**Files:**
- Modify: `web/src/lib/legal/terms.ts` (Bids section paragraphs)
- Modify: `shared/src/tos-version.ts`
- Modify: `src/common/tos-version.ts`
- Test: `web/src/lib/legal/terms.spec.ts`, `src/common/tos-version-contract.spec.ts` (existing, must still pass)

**Interfaces:**
- Produces: `TOS_VERSION` and `CURRENT_TOS_VERSION` both `'2026-12-03-draft'`.

- [ ] **Step 1: Failing test.** In `terms.spec.ts` add `describe('when reading the bids section')` with `it('states that the next highest bidder may be charged if the winner fails')` asserting the section text contains both `next highest` and `own bid`.
- [ ] **Step 2: Run** `npm run test --workspace web -- terms` (use the repo's actual web test command). Expected FAIL.
- [ ] **Step 3: Implement.** Add a third paragraph to the `bids` section: "A bid stays binding until the auction is settled. If the winning bid cannot be paid, the spot may be awarded to the next highest bidder who agreed to this clause at bidding time, and that bidder is charged the amount of their own bid on their saved card." Bump both version constants to `'2026-12-03-draft'`.
- [ ] **Step 4: Run** web test plus `npx vitest run src/common/tos-version-contract.spec.ts`. Expected PASS.
- [ ] **Step 5: Stage.** `git add web/src/lib/legal shared/src/tos-version.ts src/common/tos-version.ts`; message `docs(legal): extend bids terms for runner-up fallback`.

---

## Slice 1: schema

### Task 2: Enum value, consent column, single-`WON` index

**Files:**
- Modify: `prisma/schema.prisma` (`BidStatus` add `PAYMENT_FAILED`; `Bid` add `fallbackConsentVersion String? @map("fallback_consent_version")`)
- Create: `prisma/migrations/20261203090000_bid_fallback/migration.sql`
- Create: `src/auctions/usecases/settle-auctions/single-won-bid.int.spec.ts`

**Interfaces:**
- Produces: Prisma types `BidStatus.PAYMENT_FAILED`, `Bid.fallbackConsentVersion: string | null`; Postgres index `bids_one_won_per_auction`.

- [ ] **Step 1: Failing integration test** (reuse the int helpers used by `close-then-settle.int.spec.ts`): create an auction with two bids, set both `WON`; expect the second update to reject with a unique violation (`P2002` or the raw code via `src/common/prisma-error-codes.ts`). Second `describe('when the first WON bid is set PAYMENT_FAILED')` then a second `WON` succeeds.
- [ ] **Step 2: Run** `npm run test:integration -- single-won-bid`. Expected FAIL (no index, enum value missing).
- [ ] **Step 3: Implement schema and migration.**

```sql
ALTER TYPE "bid_status" ADD VALUE 'PAYMENT_FAILED';

ALTER TABLE "bids" ADD COLUMN "fallback_consent_version" TEXT;

CREATE UNIQUE INDEX "bids_one_won_per_auction" ON "bids"("auction_id") WHERE "status" = 'WON';
```

  Generate with `npx prisma migrate dev --create-only --name bid_fallback`, then make the file match the SQL above (the index is hand-written; add a one-line SQL comment saying Prisma cannot express a partial unique index). Run `npx prisma generate`.
- [ ] **Step 4: Run** int test plus `npm run verify:fast`. Expected PASS (existing close tests set one `WON` per auction, so they still pass).
- [ ] **Step 5: Stage**; message `feat(bids): add payment failed status, fallback consent column and single won index`.

---

## Slice 2: place bid records consent

### Task 3: DTO, service input, insert

**Files:**
- Modify: `src/bids/dto/place-bid.dto.ts`, `src/bids/bid.controller.ts`, `src/bids/bid.service.ts` (if it forwards input), `src/bids/usecases/place-bid/place-bid.usecase.ts` (`PlaceBidInput`, validate version), `src/bids/usecases/place-bid/place-bid.usecase.db.ts` (`PlaceBidSession.insertLeading`)
- Test: `place-bid.usecase.spec.ts`, `place-bid.usecase.db.spec.ts`, `place-bid.usecase.int.spec.ts`, `bid.controller.spec.ts`, DTO spec if present

**Interfaces:**
- Consumes: `CURRENT_TOS_VERSION`, `TosVersion` from `src/common/tos-version.ts`.
- Produces: `PlaceBidInput = { auctionId; bidderToken; amountCents; fallbackTosVersion: TosVersion | null }`; `PlaceBidSession.insertLeading(bidderId: BidderId, amountCents: Cents, fallbackConsentVersion: TosVersion | null): Promise<PlacedBid>`.

- [ ] **Step 1: Failing unit tests** in `place-bid.usecase.spec.ts`:
  - `describe('when fallbackTosVersion is current')` -> `insertLeading` called with the version.
  - `describe('when fallbackTosVersion is absent')` -> called with `null`.
  - `describe('when fallbackTosVersion is stale')` -> rejects `BadRequestException('tos_version_mismatch')`, logs `warn`, and no Stripe hold is requested (validate in `preflight`, before any Stripe call).
- [ ] **Step 2: Run** `npx vitest run src/bids`. Expected FAIL.
- [ ] **Step 3: Implement.** DTO: `@IsOptional() @IsString() fallbackTosVersion?: string`. Controller maps `body.fallbackTosVersion ?? null` (raw string) into `PlaceBidInput`. Usecase `preflight` checks `!== null && !== CURRENT_TOS_VERSION` -> throw; brands to `TosVersion` only after the equality check. Db `insertLeading` writes `fallbackConsentVersion` on `tx.bid.create`.
- [ ] **Step 4: Db unit and integration:** assert `fallbackConsentVersion` persisted and null when absent.
- [ ] **Step 5: Run** `npx vitest run src/bids` and `npm run test:integration -- place-bid`. Expected PASS.
- [ ] **Step 6: Stage**; message `feat(bids): record fallback consent version when placing a bid`.

---

## Slice 3: settlement fallback

### Task 4: Notifier takes the bid id; key includes the bid id

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settlement-notifier.ts`, `settle-auctions.usecase.db.ts` (`loadNotificationContext(auctionId, bidId)`), `settlement-messages.ts` (key), `notification-context.ts` (add `bidId: BidId`), `src/notifications/notifier.ts` (doc nothing), specs: `settlement-notifier.spec.ts`, `settlement-messages.spec.ts`, `settle-auctions.usecase.db.spec.ts`, `settle-auctions.usecase.db.int.spec.ts`, `close-then-settle.int.spec.ts`, `settle-auctions.usecase.spec.ts`

**Interfaces:**
- Produces: `SettlementNotifier.notify(auctionId: AuctionId, bidId: BidId, outcome: SettlementOutcome): Promise<void>`; `SettleAuctionsUsecaseDb.loadNotificationContext(auctionId: AuctionId, bidId: BidId): Promise<NotificationContext | null>` selecting that bid by `{ id: bidId, auctionId }` regardless of status; `idempotencyKey = ${auctionId}:${bidId}:${kind}`.

- [ ] **Step 1: Failing tests:** messages spec asserts key `a1:b1:settlement_paid_bidder`; notifier spec passes `bidId` to the db; db spec asserts the bid is selected by id and returns `null` when the bid does not belong to the auction; usecase spec asserts `notify(auctionId, winner.bidId, 'paid')`.
- [ ] **Step 2: Run** `npx vitest run src/auctions/usecases/settle-auctions`. Expected FAIL.
- [ ] **Step 3: Implement.** In the usecase `settle()` pass `winner.bidId`; `fail()` passes the failed winner's bid id (null winner: skip notify, the existing `error` log stays).
- [ ] **Step 4: Run** the same command plus integration. Expected PASS.
- [ ] **Step 5: Stage**; message `refactor(auctions): notify settlement outcomes by bid id`.

### Task 5: Db candidate query, handover and extended terminal failure

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts`
- Test: `settle-auctions.usecase.db.spec.ts`, `settle-auctions.usecase.db.int.spec.ts`

**Interfaces:**
- Produces:

```ts
export type FallbackCandidate = { bidId: BidId; bidderId: BidderId; amountCents: Cents };
export type FallbackLookup = { candidate: FallbackCandidate | null; failedAttempts: number };
export type HandOver = { auctionId: AuctionId; failedBidId: BidId; failedCharge: StaleHold | null; nextBidId: BidId };
findFallbackCandidate(auctionId: AuctionId): Promise<FallbackLookup>;
handOver(handOver: HandOver): Promise<boolean>;
markPaymentFailed(failed: FailedSettlement): Promise<boolean>; // FailedSettlement gains failedBidId: BidId | null
```

- Rules for `findFallbackCandidate`: bids of the auction with `status LOST`, `fallbackConsentVersion != null`, bidder `stripeCustomerId` and `defaultPaymentMethodId` not null, bidder id not in the set of bidders that own a `PAYMENT_FAILED` bid on this auction; order `amountCents desc, placedAt asc, id asc`, first row. `failedAttempts` = count of `PAYMENT_FAILED` bids on the auction.
- Rules for `handOver` (one transaction): optional FAILED escrow insert (`skipDuplicates`); `bid.updateMany({ id: failedBidId, auctionId, status: 'WON' } -> PAYMENT_FAILED)`; `bid.updateMany({ id: nextBidId, auctionId, status: 'LOST' } -> WON)`; `auction.updateMany({ id, outcome: 'PAYMENT_PENDING' } -> settlementClaimedAt null, settlementAttempts 0)`. If any of the three counts is not 1, roll back (throw an internal sentinel inside the transaction callback and catch it outside) and return `false`; otherwise `true`.
- `markPaymentFailed` additionally flips `failedBidId` `WON -> PAYMENT_FAILED` (CAS count not asserted separately; only the auction CAS decides `moved`).

- [ ] **Step 1: Failing tests (integration against Postgres, the real behaviour):**
  - `describe('when picking a candidate')`: highest consented `LOST` bid wins; unconsented bid skipped; bidder whose latest bid is unconsented skipped (consent follows the latest bid); bidder without card skipped; the failed bidder's other `LOST` bid skipped (A, B, A shape); equal amounts break by earlier `placedAt`; none eligible -> `candidate: null`; `failedAttempts` counts `PAYMENT_FAILED` bids.
  - `describe('when handing over')`: statuses end `PAYMENT_FAILED` / `WON`, auction still `PAYMENT_PENDING` with attempts 0 and no lease; FAILED escrow row written once; returns `false` and changes nothing when the auction is no longer `PAYMENT_PENDING`; returns `false` when the failed bid is not `WON`.
  - `describe('when failing terminally')`: failed bid becomes `PAYMENT_FAILED`, auction `PAYMENT_FAILED`.
  - Unit spec (mocked Prisma): query shape for the candidate (`where`, `orderBy`) and the CAS arguments.
- [ ] **Step 2: Run** `npm run test:integration -- settle-auctions.usecase.db` and the unit spec. Expected FAIL.
- [ ] **Step 3: Implement** the three db methods exactly per the rules above. Brand ids at the db boundary with `toBidId` / `toBidderId`.
- [ ] **Step 4: Run** same. Expected PASS.
- [ ] **Step 5: Stage**; message `feat(auctions): add fallback candidate query and handover to settlement db`.

### Task 6: `RunnerUpFallback` collaborator and usecase wiring

**Files:**
- Create: `src/auctions/usecases/settle-auctions/runner-up-fallback.ts`, `runner-up-fallback.spec.ts`
- Modify: `settle-auctions.usecase.ts` (`fail()` delegates; totals), `settle-auctions.module.ts` (provider), `src/auctions/auction.service.ts` (`LifecycleTickResult.handedOver`), `src/auctions/auction-scheduler.task.ts` (log line), specs for usecase, service, scheduler, `close-then-settle.int.spec.ts`

**Interfaces:**
- Consumes: Task 5 db methods; `SettlementNotifier.notify` from Task 4.
- Produces:

```ts
export const MAX_PAYER_ATTEMPTS = 3;
export type FallbackResult = 'handed_over' | 'exhausted' | 'lost_race';
@Injectable()
export class RunnerUpFallback {
  constructor(private readonly db: SettleAuctionsUsecaseDb, private readonly notifier: SettlementNotifier) {}
  fallBackFrom(input: { settlement: Settlement; failedBid: WinningBid; failedCharge: StaleHold | null; now: Date }): Promise<FallbackResult>;
}
export type SettleTotals = { paid: number; paymentFailed: number; handedOver: number; deferred: number };
type SettlementResult = 'paid' | 'payment_failed' | 'handed_over' | 'already_settled';
```

- `fallBackFrom` logic: if `settlement.raceDate <= now` -> exhausted path (warn). Else `lookup = db.findFallbackCandidate`; if `lookup.candidate === null` or `lookup.failedAttempts + 1 >= MAX_PAYER_ATTEMPTS` -> exhausted path. Exhausted path = `db.markPaymentFailed({ auctionId, failedBidId, failedCharge })`; if moved, `notifier.notify(auctionId, failedBidId, 'payment_failed')` (athlete and failed bidder, as today). Handover path = `db.handOver(...)`; if moved, `notifier.notify(...)` is called for the failed bidder only (see Task 7 outcome `handed_over`), and the result is `handed_over`; if not moved, `lost_race` with a `warn` (usecase maps it to `already_settled`).
- The `fail()` branch for "winner is null" keeps calling `markPaymentFailed` with `failedBidId: null` and no notification.

- [ ] **Step 1: Failing unit tests** in `runner-up-fallback.spec.ts` (mock db and notifier):
  - `describe('when a consenting runner-up exists')`: hands over, notifies the failed bidder once, does not notify the athlete.
  - `describe('when no candidate exists')`: terminal, notifies `payment_failed`.
  - `describe('when the cap is reached')`: with `failedAttempts` 2, terminal even though a candidate exists.
  - `describe('when the race has started')`: terminal, `findFallbackCandidate` not called.
  - `describe('when handOver loses the compare-and-set')`: returns `lost_race`, nothing notified.
  - Usecase spec: `describe('when the charge is declined')` delegates to `fallBackFrom` and counts `handedOver` / `paymentFailed` per result; `describe('when Stripe throws a transient error')` still counts `deferred` and never calls `fallBackFrom`.
  - Integration (`close-then-settle.int.spec.ts`): (1) winner declines, runner-up consented with a card: tick 1 ends `handedOver`, auction `PAYMENT_PENDING`, tick 2 charges the runner-up with `chargeSavedCard` called with the runner-up's bid id and own amount, ends `AWAITING_PROOF`, CAPTURED row on the runner-up bid, failed bid `PAYMENT_FAILED`; (2) both decline: `PAYMENT_FAILED`, no `WON` bid; (3) no consent: `PAYMENT_FAILED` as today but the failed bid is `PAYMENT_FAILED`; (4) three-deep chain stops at the cap.
- [ ] **Step 2: Run** `npx vitest run src/auctions` and `npm run test:integration -- close-then-settle`. Expected FAIL.
- [ ] **Step 3: Implement** the collaborator, wire `fail()` (`settle()` passes the failed `WinningBid` and failed PI; `reportFailMove` maps `lost_race` -> `already_settled`), register the provider, add `handedOver` to totals, `LifecycleTickResult`, `NO_SETTLEMENTS` and the scheduler log line (`handedOver=${result.handedOver}`); update the scheduler spec expectations.
- [ ] **Step 4: Run** same commands plus `npm run verify:fast`. Expected PASS. Update any HYR-12 test that asserted "winning bid stays `WON`" after a terminal failure to expect `PAYMENT_FAILED`.
- [ ] **Step 5: Stage**; message `feat(auctions): fall back to the next consenting bidder when the winner's payment fails`.

---

## Slice 4: fallback notifications

### Task 7: Message kinds and variants

**Files:**
- Modify: `src/notifications/notifier.ts` (`NotificationKind` adds `'settlement_fallback_paid_bidder' | 'settlement_fallback_failed_bidder'`), `notification-context.ts` (`isFallback: boolean`), `settlement-messages.ts` (`SettlementOutcome` adds `'handed_over'`), `settle-auctions.usecase.db.ts` (`loadNotificationContext` computes `isFallback` = the auction has any other bid in `PAYMENT_FAILED` that was earlier in the chain), `src/notifications/logging-notifier.adapter.ts` (nothing unless it switches on kind), specs: `settlement-messages.spec.ts`, `settlement-notifier.spec.ts`, db spec
- Modify: `runner-up-fallback.ts` (call `notify(..., 'handed_over')` for the failed payer on handover)

**Interfaces:**
- Produces: `settlementMessages(outcome: 'paid' | 'payment_failed' | 'handed_over', context)` returning:
  - `paid`, `isFallback` false: unchanged two messages.
  - `paid`, `isFallback` true: `settlement_fallback_paid_bidder` (runner-up receipt: spot awarded because the original winning payment failed, your bid of {amount} was charged to your saved card per the Terms you agreed to when bidding, reference) plus the unchanged athlete paid message.
  - `payment_failed`, `isFallback` false: unchanged two messages.
  - `payment_failed`, `isFallback` true: `settlement_fallback_failed_bidder` (we tried to charge your bid of {amount} after the original winner's payment failed; nothing was taken; no action needed) plus the unchanged athlete failed message.
  - `handed_over`: one message, `settlement_failed_bidder` to the failed payer only, copy as today but the closing line becomes "The spot may be offered to another bidder." instead of nothing. Athlete gets nothing.

- [ ] **Step 1: Failing tests:** one `describe` per row above. Negative checks: no message mentions another bidder's email or identity; no decline code; fallback paid text contains the amount and reference; `handed_over` returns exactly one message addressed to the bidder; keys include the bid id.
- [ ] **Step 2: Run** `npx vitest run src/auctions/usecases/settle-auctions src/notifications`. Expected FAIL.
- [ ] **Step 3: Implement** messages (placeholder copy, same stance as HYR-68), the `isFallback` read in the db context query (count of `PAYMENT_FAILED` bids on the auction excluding the bid itself > 0), and the `handed_over` call in `RunnerUpFallback`. Update the HYR-12 `fail()` terminal path call sites if the outcome type changed.
- [ ] **Step 4: Run** same plus `npm run test:integration -- close-then-settle`; extend the integration test to assert the kinds sent for the handover chain: tick 1 sends only `settlement_failed_bidder`; tick 2 sends `settlement_fallback_paid_bidder` and `settlement_paid_athlete`; the exhausted chain sends `settlement_fallback_failed_bidder` and `settlement_failed_athlete`. Expected PASS.
- [ ] **Step 5: Stage**; message `feat(auctions): notify bidders on runner-up fallback`.

---

## Self-review

- Spec coverage: F1 (Task 3 plus Task 2 column), F2 (Task 1), F3 (Task 7), F4 (Tasks 5, 6), F5 (Task 5, 6), F6 (Task 2 enum plus index, Task 5, 6), F7 (Task 2), F8 (Tasks 4, 7), F9 (Task 6 tests), F10 (`handedOver` in Task 6; attempts reset in Task 5). Q1 (athlete silent on handover) in Task 7.
- Type consistency: `fallBackFrom` input uses `Settlement`, `WinningBid`, `StaleHold` from the existing db file; `handOver` uses `HandOver` defined in Task 5; `notify(auctionId, bidId, outcome)` from Task 4 used in Tasks 6 and 7; `SettlementOutcome` extended in Task 7 only.
- Known edge to confirm during Task 5: `currentLeadingBidId` stays unchanged on handover (spec F7). If a reviewer prefers it to follow the payer, that is a one-line change inside `handOver`.
- Known gap left for follow-ups: no web consent checkbox, so until that ticket ships `fallbackConsentVersion` stays null on real bids and the feature is inert by design.
