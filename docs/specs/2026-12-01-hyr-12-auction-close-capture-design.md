# HYR-12: Auction close job: determine winner, capture winning hold - Design Spec

Status: ACCEPTED 2026-12-01. User confirmed S1 (a) separate settle step, S2 try capture then fresh charge, S3 (a) terminal PAYMENT_FAILED, S7 no data migration, stacked PR split.
Linear: HYR-12 (branch `hyr-12`). No ticket description; scope inferred from the title, HYR-8, HYR-1 and HYR-11 specs.
Plan: `docs/plans/2026-12-01-hyr-12-auction-close-capture.md`.
Depends on: HYR-8 (close job), HYR-1 (adapter, fund flow A), HYR-11 (per-bid hold, `capture_before`, `releaseHold`, unique `(pi, type)`), HYR-64. Blocks: HYR-13 (proof upload), HYR-25 (monitoring for payment + auction jobs).

## 1. Context (what exists)

- `AuctionSchedulerTask` (`@Interval(60_000)`, `AUCTION_SCHEDULER_ENABLED`, per-process `running` guard) calls `AuctionService.runLifecycleTick(now)`, which runs `materialize -> open` and, concurrently, `close`. Each phase is wrapped by `guarded()` (failure logged, counts 0).
- `CloseAuctionsUsecaseDb.closeAuction(auctionId, now, proofDeadlineAt)` is one transaction: CAS `status -> CLOSED`, then `LEADING -> WON`, `OUTBID -> LOST`, `outcome AWAITING_PROOF`, `proofDeadlineAt = raceDate + 48h`; or `outcome NO_SALE`. It never calls Stripe (HYR-8 deferred capture).
- HYR-11: every accepted bid holds a manual-capture, `off_session` PaymentIntent for the full bid amount. The `AUTHORIZED` escrow row (with `capture_before`) is written in the bid transaction. Outbid holds are released after commit by `EscrowTransactionService.releaseHold` (cancel, then `VOIDED` with `skipDuplicates`); a failed release is logged and left `AUTHORIZED`. `escrow_transactions` has unique `(stripe_payment_intent_id, type)` across all row types.
- HYR-11 4.5 contract for this ticket: capture the winner's hold if still valid, otherwise fresh `off_session` charge on `bidders.default_payment_method_id`; write `CAPTURED` / `FAILED` idempotently; release any `LOST` bid still `AUTHORIZED`; a `WON` bid with no `AUTHORIZED` row takes the fresh-charge path; decline-at-close outcome is this ticket's call.
- HYR-1 fund flow A: separate charges and transfers. Capture lands on the platform balance; the Transfer to the athlete (minus 15% / $5 min commission) happens after proof (HYR-14). Refund otherwise.
- Money: `Bid.amountCents` is already cents (`Cents` brand, `src/common/money.ts`). The "whole dollars" rule is UI/validation only (HYR-27). Stripe takes cents. No conversion anywhere.
- `StripeGateway` has `authorizeHold` / `cancelHold`; no capture or plain charge. Adapter is the only `stripe` importer (`lint:arch`). `maxNetworkRetries: 2`, 20 s timeout.
- No code reads `AuctionOutcome` except the close usecase db and tests; README documents the close step.

## 2. Scope

In:
1. A settlement step after close that collects the winning bid's money: capture the hold, or charge the saved card fresh.
2. Decline-at-close outcome.
3. Crash-safe, multi-instance-safe retries for transient Stripe / DB errors.
4. Release of losing holds still `AUTHORIZED` on the auction being settled.
5. Escrow rows `CAPTURED`, `FAILED`, `VOIDED` for this flow.
6. Gateway port + adapter methods `captureHold`, `chargeSavedCard`.
7. Tick counters and log lines HYR-25 can alert on. README.

Out (section 9 follow-ups): runner-up fallback, notifications, SCA recovery, soft-decline retry schedule, Transfer / commission / refund (HYR-14), global stale-hold sweep and `payment_intent.*` webhooks (HYR-11 follow-ups), any HTTP endpoint or UI.

## 3. Decisions

### S1 (needs user answer): capture inside close, or a separate settlement step?

| Option | What happens | For | Against |
|---|---|---|---|
| (a) Separate settlement phase with a `PAYMENT_PENDING` outcome (RECOMMENDED) | Close stays DB-only and sets `outcome PAYMENT_PENDING` (no proof deadline yet). A new `SettleAuctionsUsecase` runs right after close in the same tick, selects `CLOSED + PAYMENT_PENDING`, claims a short lease, calls Stripe outside any transaction, then in one transaction writes the escrow row and moves the outcome to `AWAITING_PROOF` (+ `proofDeadlineAt`) or `PAYMENT_FAILED`. | No Stripe call under a lock. Crash recovery is "the row is still `PAYMENT_PENDING`", picked up next tick. `AWAITING_PROOF` keeps one meaning for HYR-13: money is in. Query for HYR-25 is trivial (`PAYMENT_PENDING` older than N). | One new outcome value plus two auction columns. The proof deadline moves from close to settlement (same value, computed from `raceDate`). |
| (b) Capture inline right after the close transaction, no new state | `CloseAuctionsUsecase.close` commits, then calls Stripe for the same auction. | No schema change. | A crash or transient error between commit and capture leaves an `AWAITING_PROOF` auction with an uncaptured hold and nothing that retries it. Needs a sweep "WON bid without CAPTURED row", whose query and meaning are fuzzier, and HYR-13 would see unpaid auctions as awaiting proof. |
| (c) Separate job / interval for settlement | Same as (a) but its own `@Interval`. | Independent cadence. | Nothing needs a different cadence; one more scheduler surface for no gain. Same tick, sequential after close, gives same-minute capture. |

Recommendation: (a).

### S2 (needs user answer): expired or unusable hold

Recommendation: always try to capture the winner's `AUTHORIZED` hold first, whatever `capture_before` says; only if Stripe says the hold is no longer capturable (`charge_expired_for_capture`, or the PI is `canceled`, or still `requires_capture` after an expiry error) release it (`releaseHold`: cancel tolerant of already-canceled, then `VOIDED`) and charge the saved card fresh.
- Why not skip capture when `capture_before` is past (HYR-11 wording): `capture_before` is advisory; a hold near its deadline may still capture, and trying costs one API call. Releasing before charging guarantees the bidder never carries both a live hold and a charge.
- If the release throws (cancel failed and PI not canceled), the settlement is deferred to the next tick, never charged fresh while the old hold might still be captured.
- Fresh charge: automatic capture, `confirm: true`, `off_session: true`, card only, `metadata { auctionId, bidId, bidderId, purpose: 'auction_close_charge' }`, idempotency key `close-charge:<bidId>` (deterministic: retries after a lost response return the same PI instead of charging twice). Capture key `close-capture:<paymentIntentId>`.
- SCA: off-session `authentication_required` (card error) or a returned `requires_action` is a decline (no customer is present to authenticate). US-only cards make this rare (HYR-11 risk list). Recovery flow is a follow-up.
- Alternative: honor `capture_before` strictly and skip capture when past. Rejected: no gain, one more branch.

### S3 (needs user answer): decline at close

| Option | What happens | For | Against |
|---|---|---|---|
| (a) Terminal `PAYMENT_FAILED`, no runner-up, no retry of declines (RECOMMENDED for MVP) | Decline / unusable card / missing card -> `outcome PAYMENT_FAILED`, `FAILED` escrow row when a PI exists, `warn` log with the decline code. Winning bid stays `WON`. Athlete gets nothing for that zone. | Smallest, honest, auditable. Only early leaders whose hold expired can reach it (HYR-11 D1). | Athlete loses a sale a runner-up might have paid. Nobody is notified (no email infra yet). |
| (b) Fall back to the next-highest bidder | Charge the runner-up `off_session` for their own (lower) bid. | Recovers revenue. | Runner-up's hold was released when outbid, so this is a fresh charge for a bid they think they lost: needs ToS wording and probably consent/notification. Chains (runner-up declines too), ordering, multiple `WON`. Own ticket. |
| (c) Retry declines over a window (for example 3 attempts over 24 h) before `PAYMENT_FAILED` | Soft declines (`insufficient_funds`) may succeed later. | Some recovery without involving other bidders. | Retrying a hard decline is pointless and can look like card testing to Radar; the race is only ~5 days after close and the athlete must know whether to wear the logo. Needs per-attempt keys. |

Recommendation: (a) now; (b) and (c) as separate tickets if decline data justifies them. Transient errors (network, 5xx, misconfiguration) are not declines: they never produce `PAYMENT_FAILED` and are retried (S6).

New enum values: `AuctionOutcome.PAYMENT_PENDING`, `AuctionOutcome.PAYMENT_FAILED`. No new `BidStatus`.

### S4: amount, currency, fee

- Capture `amount_to_capture` = winning bid `amountCents` (equals the hold amount by construction, HYR-11 D19). Fresh charge amount = winning bid `amountCents`. Currency `usd` (existing `HOLD_CURRENCY`). Cents end to end; no dollar conversion.
- No `application_fee_amount` (separate charges and transfers: there is no connected account on the charge). `Auction.commissionCents` stays null; HYR-14 computes it when it creates the Transfer.

### S5: escrow rows

| Path | Rows written | Unique `(pi, type)` interaction |
|---|---|---|
| Hold captured | `(holdPi, CAPTURED, amount)` | Coexists with `(holdPi, AUTHORIZED)`. |
| Hold unavailable, fresh charge succeeds | `(holdPi, VOIDED)` via `releaseHold`, `(newPi, CAPTURED)` | Different PIs. |
| Fresh charge declined with a PI | `(newPi, FAILED)` | |
| Declined without a PI id, unusable or missing card | none (auction outcome is the record) | `stripe_payment_intent_id` is NOT NULL. |
| Stale `LOST` hold | `(lostPi, VOIDED)` via `releaseHold` | Same as HYR-11 outbid release. |

All inserts use `createMany({ skipDuplicates: true })`, so a retried settlement never trips P2002. `CAPTURED` / `FAILED` and the outcome change are one transaction with a CAS on `outcome = PAYMENT_PENDING`.

### S6: retries, concurrency, idempotency

- Lease: `auctions.settlement_claimed_at` + `settlement_attempts`. Claim is a CAS `updateMany` (`outcome PAYMENT_PENDING AND (claimed_at IS NULL OR claimed_at <= now - 5 min)`), setting `claimed_at = now`, `attempts + 1`. Only the claimant calls Stripe. Same pattern as the HYR-1 webhook lease.
- Transient failure (any throw: `StripeUnavailableError`, `StripeMisconfiguredError`, DB error, release failure): log `error` with auction id and attempt number, leave the lease in place. It expires after 5 minutes, which is the backoff. No attempt cap: the auction stays `PAYMENT_PENDING` and visible until fixed (HYR-25 alerts on it). Terminal transitions clear `claimed_at`.
- Crash after Stripe succeeded but before the DB write: next claim repeats the same call. Capture of an already-captured PI returns `payment_intent_unexpected_state`; the adapter retrieves and treats `succeeded` as captured. Fresh charge reuses `close-charge:<bidId>`, so Stripe replays the same PI.
- Known limit: Stripe keeps idempotency keys at least 24 h. A fresh charge whose response was lost and whose retries keep failing transiently for more than 24 h could be charged twice. Mitigated by the HYR-25 alert on `PAYMENT_PENDING` older than 1 h; reconciliation by PI metadata is a follow-up.
- Settlement pages by `id` cursor (page 100) like the other phases; per-auction errors isolated.

### S7 (needs user answer): auctions already `AWAITING_PROOF` before this ships

No data migration. Bidding was never exposed publicly (HYR-40/HYR-64 launch gate), so production has no closed auctions with holds. Dev/test databases may have `AWAITING_PROOF` auctions with uncaptured holds; they stay as they are and their holds lapse at `capture_before`. Alternative: a one-off SQL moving `AWAITING_PROOF` auctions without a `CAPTURED` row back to `PAYMENT_PENDING` (about 10 lines in the migration).

### Other decisions (judgment)

| # | Question | Decision |
|---|---|---|
| S8 | Losing holds at close | Settlement releases every `LOST` bid of the auction whose latest escrow row is `AUTHORIZED` (`releaseHold`, best-effort, `error` log on failure, does not block the winner). Global sweep across auctions stays the HYR-11 follow-up. |
| S9 | Usecase layer | Yes: `src/auctions/usecases/settle-auctions/` (`.usecase.ts`, `.usecase.db.ts`, `.module.ts`). Several intents (capture, release + charge, fail), own queries. `AuctionService` stays a delegate. |
| S10 | Where Stripe orchestration lives | In the settle usecase, using `StripeGateway` directly for capture / charge and `EscrowTransactionService.releaseHold` for releases. The usecase db writes `CAPTURED` / `FAILED` itself, because they must commit atomically with the outcome change. |
| S11 | Proof deadline | Set on the `AWAITING_PROOF` transition (`proofDeadline(raceDate)`, unchanged formula). Close no longer computes it. |
| S12 | Winning bid missing on a `PAYMENT_PENDING` auction (data anomaly) | `error` log, outcome `PAYMENT_FAILED`, so it does not loop forever. |
| S13 | Tick ordering | `materialize -> open` concurrently with `close -> settle`. Settlement runs after close in the same tick so a fresh close is captured within the same minute. |
| S14 | Non-`succeeded` statuses from a fresh charge | `requires_action` / `requires_payment_method` / `processing` -> best-effort cancel, then `declined` with the status as reason (`processing` is practically unseen for cards; flagged in risks). |
| S15 | Grill step | `grill-me` is interactive and no user was reachable from this agent; the risky branches (double charge, crash windows, lease expiry during a slow call, expired hold vs fresh charge) were stress-tested by the planner and are covered by S2, S5, S6 and section 8. |

## 4. Design

### 4.1 Flow per tick

```
AuctionService.runLifecycleTick(now)
  Promise.all([
    materialize -> open,
    close (DB only: WON/LOST, outcome PAYMENT_PENDING | NO_SALE)
      -> settle
  ])

SettleAuctionsUsecase.execute(now)
  for each auctionId in db.findPending(staleBefore) (paged):
    db.claim(auctionId, now, staleBefore)            -> false: skip
    settlement = db.loadSettlement(auctionId)        -> null: skip
    release stale LOST holds (best-effort)
    winner missing                                   -> markPaymentFailed, error log
    hold present:
      stripe.captureHold(holdPi, amount)
        captured                                     -> markPaid(holdPi)
        hold_unavailable -> escrow.releaseHold(hold) -> fresh charge
    fresh charge:
      card missing                                   -> markPaymentFailed
      stripe.chargeSavedCard(...)
        charged                                      -> markPaid(newPi)
        declined                                     -> markPaymentFailed(FAILED row if pi)
        payment_method_unusable                      -> markPaymentFailed
    any throw                                        -> deferred (lease left, retried after 5 min)
```

### 4.2 Gateway port (`src/stripe/stripe-gateway.ts`)

```ts
export type HoldCapture = { outcome: 'captured' } | { outcome: 'hold_unavailable'; reason: string };

export type ChargeSavedCardInput = {
  customerId: StripeCustomerId;
  paymentMethodId: StripePaymentMethodId;
  amountCents: Cents;
  auctionId: AuctionId;
  bidId: BidId;
  bidderId: BidderId;
};

export type CardCharge =
  | { outcome: 'charged'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'declined'; paymentIntentId: StripePaymentIntentId | null; reason: string }
  | { outcome: 'payment_method_unusable'; reason: string };

abstract captureHold(paymentIntentId: StripePaymentIntentId, amountCents: Cents): Promise<HoldCapture>;
abstract chargeSavedCard(input: ChargeSavedCardInput): Promise<CardCharge>;
```

Adapter `captureHold`: `paymentIntents.capture(pi, { amount_to_capture }, { idempotencyKey: 'close-capture:<pi>' })`. Success with status `succeeded` -> captured. Error code `payment_intent_unexpected_state` or `charge_expired_for_capture` -> retrieve: `succeeded` -> captured; `canceled` or `requires_capture` -> `hold_unavailable` (reason = error code); anything else -> `error` log + `StripeUnavailableError`. `requires_capture` counts as lapsed only after `charge_expired_for_capture`; after `payment_intent_unexpected_state` it throws `StripeUnavailableError` (retried). A `StripeCardError` on capture -> `hold_unavailable` (reason = decline code), so the usecase releases and charges fresh. Other errors -> existing `toDomainError`.

Adapter `chargeSavedCard`: `paymentIntents.create` as in S2. `succeeded` -> charged. Other status -> best-effort cancel, `declined` with status. `StripeCardError` -> `declined` with `decline_code ?? code` and the PI id from `error.payment_intent.id` (branded, null when absent or malformed). `StripeInvalidRequestError` on `param: payment_method` -> `payment_method_unusable`. Everything else throws through `toDomainError`.

### 4.3 Data

Schema:
- `enum AuctionOutcome`: append `PAYMENT_PENDING`, `PAYMENT_FAILED`.
- `Auction`: `settlementClaimedAt DateTime? @map("settlement_claimed_at") @db.Timestamptz(3)`, `settlementAttempts Int @default(0) @map("settlement_attempts")`.
- Migration `20261201090000_auction_settlement`: two `ALTER TYPE ... ADD VALUE` (not used in the same transaction) + `ALTER TABLE auctions ADD COLUMN` x2. No new index: `PAYMENT_PENDING` rows are few and `[status, openAt, closeAt]` narrows on `status = CLOSED`.

`SettleAuctionsUsecaseDb`:
- `findPending(staleBefore, after, limit): Promise<AuctionId[]>`
- `claim(auctionId, now, staleBefore): Promise<boolean>`
- `loadSettlement(auctionId): Promise<Settlement | null>`: race date, attempts, `WON` bid (id, bidder, amount), bidder card (`stripeCustomerId` + `defaultPaymentMethodId`, both branded, null if either missing), winner hold (latest escrow row when `AUTHORIZED`), stale holds (`LOST` bids whose latest row is `AUTHORIZED`).
- `markPaid({ auctionId, bidId, paymentIntentId, amountCents, proofDeadlineAt }): Promise<boolean>`: transaction, `CAPTURED` insert (skipDuplicates) + CAS `PAYMENT_PENDING -> AWAITING_PROOF`, `proofDeadlineAt`, `settlementClaimedAt null`.
- `markPaymentFailed({ auctionId, failedCharge }): Promise<boolean>`: transaction, optional `FAILED` insert + CAS `PAYMENT_PENDING -> PAYMENT_FAILED`, `settlementClaimedAt null`.

`CloseAuctionsUsecaseDb.closeAuction(auctionId, now)`: the won branch sets `outcome PAYMENT_PENDING` and no deadline; `DueToClose` drops `raceDate`.

### 4.4 Contract for dependents

- HYR-13 (proof): `AWAITING_PROOF` now means "money captured on the platform"; `proofDeadlineAt` set at that moment. `PAYMENT_PENDING`, `PAYMENT_FAILED`, `NO_SALE` never expect proof.
- HYR-14 (transfer/refund): the funds are the `CAPTURED` row of the `WON` bid (PI id, amount). Commission computed there. A refund writes `REFUNDED` on that PI (one per PI, HYR-11 note).
- HYR-25 (monitoring): alert on `outcome PAYMENT_PENDING AND closeAt < now - 1h`, on `settlement_attempts >= 3`, on `PAYMENT_FAILED` count, and on log lines `Auction <id> settlement deferred` (error) / `payment failed` (warn). Tick log gains `paid`, `paymentFailed`, `settlementDeferred`.

### 4.5 Logging

- `log` per tick when any count is non-zero (existing line, three new counters).
- `warn`: hold unavailable (PI, reason, `capture_before`), decline (auction, bid, PI, decline code), missing card, CAS lost on a terminal write.
- `error`: deferred settlement (auction, attempt, message), failed stale-hold release (bid, PI), missing winning bid.
- Never log card brand, last4, customer email.

## 5. Testing

- Adapter spec: capture success shape + key; already captured -> captured; expired -> unavailable; canceled -> unavailable; unexpected other status -> `StripeUnavailableError`; transport error -> unavailable error. Charge: request shape + key; `succeeded`; `requires_action` (cancel + declined); card error with and without PI; invalid payment method -> unusable; other invalid request -> rejected.
- Settle usecase db spec (mocked Prisma): query shapes for each method, CAS predicates, `skipDuplicates`.
- Settle usecase db int spec (throwaway Postgres): concurrent claims -> one wins; stale lease reclaimable; `loadSettlement` picks the latest row per bid and finds stale `LOST` holds; `markPaid` twice -> one `CAPTURED`, second returns false; `markPaymentFailed` writes `FAILED`; migration enum values usable.
- Settle usecase spec (mocked db, gateway, escrow; nested `describe('when ...')`): hold captured; hold unavailable -> release -> charge (order asserted); release fails -> deferred, no charge; no hold -> charge; charged / declined with PI / declined without PI / unusable / no card; Stripe throws -> deferred, no terminal write; claim lost -> nothing; stale holds released and their failure does not block; missing winner; totals; one auction failing does not stop the next; paging.
- Close usecase + db specs updated for `PAYMENT_PENDING`; place-bid int spec close race updated.
- `AuctionService` spec: settle runs after close; settle failure guarded; counters. Task spec: log line.
- Close -> settle int spec with a fake gateway: closing an auction with a held leader ends `AWAITING_PROOF` with `CAPTURED`; decline ends `PAYMENT_FAILED`.
- Manual QA (test mode): `pm_card_visa` hold captured; force expiry by capturing after `stripe payment_intents cancel` -> fresh charge; `pm_card_chargeDeclinedInsufficientFunds` saved -> `PAYMENT_FAILED`; `pm_card_authenticationRequired` -> `PAYMENT_FAILED`.

## 6. Deploy

No env vars, no new dependency, no new webhook subscription. Migration before code (enum values must exist before the close step writes `PAYMENT_PENDING`; Prisma `migrate deploy` in the release step already does this). Turning the scheduler off (`AUCTION_SCHEDULER_ENABLED=false`) also stops settlement.

## 7. Size and split

Estimated ~1_950 changed lines including tests (docs excluded). Backend only, one actor (system job acting on bidder payments). Over the ~800 cap, so four stacked PRs after the docs PR:

| PR | Content | Est. lines | Depends on |
|---|---|---|---|
| docs | this spec + plan | docs only | none |
| A: gateway capture + charge | port types, adapter `captureHold`, `chargeSavedCard`, adapter specs | ~450 | none |
| B: settlement data | migration + schema, `SettleAuctionsUsecaseDb` + unit spec + int spec | ~600 | none (parallel with A) |
| C: settle usecase | `SettleAuctionsUsecase` + module + spec (no wiring, no caller yet) | ~600 | A, B |
| D: wiring | close sets `PAYMENT_PENDING`, `AuctionService` close -> settle, tick counters, task log, module import, close -> settle int spec, place-bid int spec fix, README | ~350 | C |

A, B, C merged alone change no runtime behavior. D switches it on. No frontend.

## 8. Risks accepted

- Double charge if a fresh-charge response is lost and transient failures persist past Stripe's 24 h idempotency window (S6). HYR-25 alert at 1 h.
- A `processing` fresh charge is canceled-and-failed; if it later succeeds, money sits on the platform for a `PAYMENT_FAILED` auction until a `payment_intent.succeeded` webhook reconciles it (follow-up). Not observed for cards.
- Lease shorter than a stuck Stripe call: a second instance may repeat the call; deterministic idempotency keys make the repeat return the same result.
- Card changed between fresh-charge attempts: `close-charge:<bidId>` reused with a different `payment_method` gets a Stripe idempotency error (`StripeRejectedError`) and defers every tick. Do not put the card id in the key (that drops double-charge protection). PR C logs this case distinctly so the HYR-25 `PAYMENT_PENDING` alert catches it. Pinning the card at the first attempt is a follow-up.
- `PAYMENT_FAILED` is silent to bidder and athlete until notifications exist.
- A failed stale-hold release after the auction leaves `PAYMENT_PENDING` is not retried here; Stripe releases it at `capture_before`; global sweep is a follow-up.

## 9. Follow-ups (own tickets)

1. Runner-up fallback on `PAYMENT_FAILED` (S3 b), with ToS wording.
2. Notify winner / athlete of capture and of payment failure (needs email infra).
3. SCA recovery for `authentication_required` at close (on-session confirmation link).
4. Soft-decline retry schedule (S3 c), only if data justifies it.
5. HYR-25: alerts listed in 4.4.
6. Reconcile charges by PI metadata (`purpose: auction_close_charge`) and `payment_intent.*` webhooks (extends HYR-11 follow-up 3).
7. HYR-14: Transfer, commission, refunds from the `CAPTURED` row.
8. Cleanup: delete unused `EscrowTransactionService.hasActiveAuthorization` (HYR-11 follow-up 7; still no caller).
