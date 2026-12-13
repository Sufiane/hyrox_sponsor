# HYR-74 Settlement Earlier-Charge Wait Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give a settlement that waits on an earlier close charge (a) a stable alert code, (b) a deadline after which it fails the bid, and (c) a staff exit for unadoptable charges.

**Architecture:** All decisions stay in `src/auctions/usecases/settle-auctions/`. Pure rules live in `earlier-charge.ts` and `auction-window.ts`. A new usecase `resolve-stuck-settlement` reuses the settle module's db, fallback and notifier (interim shortcut, spec section 6).

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16), `vitest-mock-extended`. No schema change.

**Spec:** `docs/specs/2026-12-13-hyr-74-settlement-earlier-charge-wait-design.md`. Assumes every recommendation in spec section 9. If the user changes one, stop and re-plan the affected slice.

## Proposed ticket split (stacked PRs, one commit each)

Total about 1,570 lines with tests and docs, over the ~800 cap, so five sequential PRs. All backend, no frontend, no schema. Actor: system job (S1, S2) and staff (S3a, S3b).

| Slice | Content | Est. lines | Depends on |
|---|---|---|---|
| S1 | alert codes, runbook rows, dispute verification | ~150 | none |
| S2 | wait deadline | ~420 | S1 |
| S3a | classifier extraction, `fail-payment` endpoint, lease release | ~600 | S2 |
| S3b | `adopt-charge` endpoint | ~300 | S3a |
| S4 | runbook staff steps, README | ~100 | S3b |

The docs PR (spec and this plan) goes first and carries no code.

## Global Constraints

- Repo style: explicit return types; no single-letter variables; braces and own-line bodies for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; `private readonly` constructor params; no comments except a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: usecases never import Prisma. Branded ids from `src/common/ids.ts`, `stripe-ids.ts`, `money.ts`. Errors are snake_case codes; log the readable detail with the class `Logger`.
- Tests: nested `describe('when ...')`, `it` titles state only the outcome, shared setup in the describe's `beforeEach`.
- Conventional commits, one commit per slice, for example `feat(settlement): alert code for processing close charges`. Stage and stop; do not commit before the user runs `/crit`.
- Branch naming: `hyr-74` for S1 and stacked `hyr-74-b`, `hyr-74-c`, `hyr-74-d`, per the HYR stack convention; rename before opening a PR.
- Commands: run from the worktree root. Unit: `npx vitest run <path>`. Lint/types: the repo scripts in `package.json` (read them, do not guess). Integration specs need the throwaway Postgres (see `docs/` HYR-42 notes).

---

## Slice S1: alert codes and dispute verification

Files:
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts`
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`
- Modify: `docs/runbooks/payment-job-alerts.md`

### Task S1.1: coded log for a processing close charge

- [ ] Write failing tests in `settle-auctions.usecase.spec.ts`. New `describe('when a close charge is processing')` with two nested describes:
  - `when the charge was just submitted` (`chargeSavedCard` returns `processing`): expects `logger.warn` called with a string starting `settlement_close_charge_processing: Auction <id> bid <bid> close charge <pi>`; result `deferred`.
  - `when an earlier charge is processing` (`findCloseCharges` returns a `processing` snapshot): same prefix; no second charge submitted.
  Follow how the file already spies on `Logger.prototype` (read the existing `settlement_earlier_charge_unadoptable` test and mirror it).
- [ ] Run, confirm both fail.
- [ ] Implement: in `chargeSavedCard` change the processing warn to `` `settlement_close_charge_processing: Auction ${...} bid ${...} close charge ${charge.paymentIntentId} is processing, waiting` ``. In `resolveEarlierCharge`, before the `status !== 'processing'` error branch, add a `warn` with the same code when `earlier.status === 'processing'` and drop the generic `found with status` line for that case so only one line is emitted. Keep the generic line for every other status.
- [ ] Run the spec file; all pass.

### Task S1.2: runbook rows and dispute verification

- [ ] In `docs/runbooks/payment-job-alerts.md` section 3 add rows for `settlement_close_charge_processing` (warn, expected to clear in minutes, page only via `settlement_stuck`) and `settlement_earlier_charge_wait_expired` (marked "ships with S2"). Section 4 gets rule 7: `settlement_close_charge_processing` to the low-urgency channel; rule 8: `settlement_earlier_charge_wait_expired` at error. Edit the `settlement_earlier_charge_unadoptable` row to say the auction waits until the deadline (S2) and mention that staff exit arrives in S3.
- [ ] Manual, Stripe test mode, record the result in the PR description and, if it differs from the spec, in spec section 3: create a charge with card `4000000000000259`, resolve the dispute as won with evidence `winning_evidence`, then `stripe charges retrieve <id> --expand dispute` and note `disputed` and `dispute.status`. Needs an `sk_test` key; if not available, say so in the PR and leave the assumption marked unverified.
- [ ] Stage. Suggested commit: `feat(settlement): stable alert code for processing close charges`.

---

## Slice S2: wait deadline

Files:
- Modify: `src/stripe/stripe-gateway.ts` (add `createdAt: Date` to `IntentSnapshot`)
- Modify: `src/stripe/stripe.adapter.ts` (`toIntentSnapshot`: `createdAt: secondsToDate(intent.created)`; `secondsToDate` already exists in the file)
- Modify: `src/stripe/stripe.adapter.spec.ts`
- Modify: `src/auctions/auction-window.ts` and `src/auctions/auction-window.spec.ts`
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts` and `.spec.ts`
- Modify: every spec literal of `IntentSnapshot` (grep `origin:` in `src/**/*.spec.ts`: `earlier-charge.spec.ts`, `settle-auctions.usecase.spec.ts`, `reconcile-intent.spec.ts`, `decide-reconciliation.spec.ts`, `reconcile-payments.usecase.spec.ts`, `close-then-settle.int.spec.ts`, `stripe.adapter.spec.ts`). Give each `createdAt: new Date('2026-12-01T00:00:00.000Z')` unless a test needs a specific time.

### Task S2.1: snapshot carries the creation time

- [ ] Failing adapter test: `findCloseCharges` and `listIntents` results contain `createdAt` equal to the stub `created` seconds converted. Run, see failure.
- [ ] Add the field and mapping. Fix all literal usages until `tsc` is clean (the repo type-check script).
- [ ] Run adapter and all touched specs; pass.

### Task S2.2: deadline helper

- [ ] Failing tests in `auction-window.spec.ts`, describing `earlierChargeWaitDeadline(createdAt, raceDate)`:
  - `when the race is more than 72 hours after creation` returns `createdAt + 72 h`
  - `when the race is sooner than that` returns `raceDate`
  - `when both are equal` returns that instant
- [ ] Implement beside `paymentActionDeadline`:

```ts
export const EARLIER_CHARGE_WAIT_HOURS = 72;

export function earlierChargeWaitDeadline(createdAt: Date, raceDate: Date): Date {
  const windowEnd = new Date(createdAt.getTime() + EARLIER_CHARGE_WAIT_HOURS * MILLIS_PER_HOUR);

  return windowEnd.getTime() < raceDate.getTime() ? windowEnd : raceDate;
}
```

- [ ] Run spec; pass.

### Task S2.3: settlement honors the deadline

- [ ] Failing tests in `settle-auctions.usecase.spec.ts`, new `describe('when an earlier charge is waiting')` (fake `now` via the `execute(now)` argument; set `raceDate` on the settlement fixture):
  - `when the deadline has not passed` for `processing` and for unadoptable: result stays `deferred`, no fallback call.
  - `when the deadline has passed` for each of `processing`, `succeeded` refunded, `succeeded` disputed, `succeeded` other amount, `requires_capture`: `fallback.fallBackFrom` called once with `failedCharge: null`; error log starts `settlement_earlier_charge_wait_expired:` and contains the intent id and status; result follows `FALLBACK_RESULTS`.
  - `when the race has started` and fallback exhausts: result `payment_failed`.
  - `when a fresh charge returns processing`: no deadline logic, still `deferred`.
- [ ] Implement in `resolveEarlierCharge`: replace the final `return { outcome: 'pending' }` with

```ts
if (now.getTime() >= earlierChargeWaitDeadline(earlier.createdAt, settlement.raceDate).getTime()) {
  this.logger.error(`settlement_earlier_charge_wait_expired: ${where} still ${earlier.status}, failing the bid`);

  return { outcome: 'failed', failedPaymentIntentId: null };
}

return { outcome: 'pending' };
```

  Keep the existing unadoptable error log ahead of it. Note `settle` passes `collection.failedPaymentIntentId` to `fail`, so `null` records no FAILED escrow row (intentional, spec section 5).
- [ ] Int spec: extend `close-then-settle.int.spec.ts` (read its existing helpers first): a `PAYMENT_PENDING` auction with a refunded earlier charge older than 72 h and a runner-up bid ends with the runner-up `WON` and the auction `PAYMENT_PENDING` again, attempts reset; with no runner-up it ends `PAYMENT_FAILED`.
- [ ] Update runbook row for `settlement_earlier_charge_wait_expired` (remove "ships with S2") and add the step "check Stripe for money held on the intent in the log".
- [ ] Stage. Suggested commit: `feat(settlement): fail the bid when an earlier close charge waits too long`.

---

## Slice S3a: classifier, lease release, fail-payment

Files:
- Modify: `src/auctions/usecases/settle-auctions/earlier-charge.ts` and `earlier-charge.spec.ts`
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts` (use the classifier; behavior unchanged)
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts` and `.db.spec.ts` and `.db.int.spec.ts` (add `releaseLease`)
- Create: `src/auctions/usecases/resolve-stuck-settlement/resolve-stuck-settlement.usecase.ts` and `.spec.ts`
- Create: `src/auctions/usecases/resolve-stuck-settlement/resolve-stuck-settlement.module.ts`
- Create: `src/auctions/usecases/resolve-stuck-settlement/staff-settlement.controller.ts` and `.spec.ts`
- Create: `src/auctions/usecases/resolve-stuck-settlement/dto/settlement-params.dto.ts` (AuctionId param, copy `src/proofs/dto/auction-id-params.dto.ts`)
- Modify: `src/app.module.ts` (import the module); `src/staff-auth/token-isolation.spec.ts` (add the route if the spec enumerates staff routes; read it first)
- Check: `src/common/domain-error.ts` for the 404/409 error classes and how they map to HTTP (reuse; add a conflict class only if none exists, in its own small commit within the slice).

### Task S3a.1: pure classifier (no behavior change)

- [ ] Failing tests in `earlier-charge.spec.ts` for `classifyEarlierCharge(earlier: IntentSnapshot | null, amountCents): EarlierChargeClass` with values `'none' | 'adopt' | 'authenticate' | 'fail' | 'processing' | 'needs_staff'`:
  - `when there is no earlier charge` returns `none`
  - adoptable returns `adopt`; `requires_action` returns `authenticate`; `requires_payment_method` and `canceled` return `fail`; `processing` returns `processing`; refunded, disputed, other amount, `requires_capture`, `other` return `needs_staff`.
- [ ] Implement in `earlier-charge.ts` using `isAdoptable`.
- [ ] Refactor `resolveEarlierCharge` to switch on the class. All existing settle tests must pass unchanged.

### Task S3a.2: lease release

- [ ] Failing db unit test: `releaseLease(auctionId)` calls `auction.updateMany` with `where: { id, status: 'CLOSED', outcome: 'PAYMENT_PENDING' }` and `data: { settlementClaimedAt: null }`, returns void. Int spec: after `claim`, `releaseLease` makes `findPending` return the auction again.
- [ ] Implement.

### Task S3a.3: usecase `ResolveStuckSettlementUsecase.fail(auctionId, staffId)`

- [ ] Failing tests (mock db, stripe, fallback; nested describes):
  - `when the auction is not CLOSED and PAYMENT_PENDING` (`claim` false and a follow-up read says absent): throws 404 `auction_not_found` or 409 `settlement_not_waiting`. Decide with one db read `exists(auctionId)` only if `claim` returns false and the lease cause cannot be told apart; simplest: `claim` false means 409 `settlement_busy_or_not_waiting` is too vague, so add `db.findOutcome(auctionId)` returning `{ outcome, leaseHeld } | null` (small db method, unit test) and map: null to 404, outcome not `PAYMENT_PENDING` to 409 `settlement_not_waiting`, lease held to 409 `settlement_busy`.
  - `when there is no pinned card or winner`: release lease, 409 `no_earlier_charge`.
  - `when no earlier charge exists`: release lease, 409 `no_earlier_charge`.
  - `when the charge is processing`: release lease, 409 `charge_still_processing`.
  - `when the charge is adoptable or needs authentication`: release lease, 409 `charge_not_failable`.
  - `when the charge needs staff`: calls `fallback.fallBackFrom({ settlement, failedBid: winner, failedCharge: null })`; logs `settlement_staff_action action=fail auction=<id> staff=<staffId> intent=<pi>` at warn; resolves.
  - `when the fallback loses the race` (`lost_race`): 409 `settlement_not_waiting`.
  - `when the fallback defers`: resolves (lease stays until it lapses); log warn.
- [ ] Implement. Flow: `findOutcome` -> `claim(auctionId, now, staleBefore)` -> `loadSettlement` -> classify using `stripe.findCloseCharges(pinnedCard.customerId, winner.bidId)` and `pickEarlierCharge` -> act. Any early decline calls `releaseLease` in a `finally`-free explicit path (no `finally` hiding errors; use a small private `decline(auctionId, code)` that releases then throws).
- [ ] The usecase depends on `SettleAuctionsUsecaseDb`, `StripeGateway`, `RunnerUpFallback` (all exported from `SettleAuctionsModule`/`StripeModule`). Add a one-line note in the PR description that this is the interim shared-db shortcut (follow-up F5).

### Task S3a.4: controller and module

- [ ] Controller tests (mirror `staff-proof-review.controller.spec.ts`): `StaffGuard` metadata present; `POST :auctionId/fail-payment` is 204 and calls the usecase with `staffId` from `CurrentStaffId`; invalid id is rejected by the DTO.
- [ ] Controller:

```ts
@Controller('staff/settlements')
@UseGuards(StaffGuard)
export class StaffSettlementController {
  constructor(private readonly usecase: ResolveStuckSettlementUsecase) {}

  @Post(':auctionId/fail-payment')
  @HttpCode(204)
  failPayment(@CurrentStaffId() staffId: StaffId, @Param() params: AuctionIdParamsDto): Promise<void> {
    return this.usecase.fail(params.auctionId, staffId, new Date());
  }
}
```

- [ ] Module imports `SettleAuctionsModule`, `StripeModule`, staff-auth module (copy how the proofs module gets `StaffGuard`). Register in `AppModule`.
- [ ] Update `token-isolation.spec.ts` if applicable (bidder and athlete tokens must be rejected on the new route).
- [ ] Manual test mode: refund a close charge of a `PAYMENT_PENDING` test auction, call the endpoint, confirm runner-up or `PAYMENT_FAILED`, and the audit log line.
- [ ] Stage. Suggested commit: `feat(settlement): staff endpoint to fail a payment stuck on an earlier charge`.

---

## Slice S3b: adopt-charge

Files:
- Modify: `resolve-stuck-settlement.usecase.ts` and `.spec.ts`
- Modify: `staff-settlement.controller.ts` and `.spec.ts`
- Create: `src/auctions/usecases/resolve-stuck-settlement/dto/adopt-charge.dto.ts` (`paymentIntentId`: validated with the project's `stripePaymentIntentId` constructor via the same DTO transform used for other Stripe ids; copy an existing DTO that accepts a Stripe id, grep `stripePaymentIntentId` in `dto/`)

### Task S3b.1: usecase `adopt(auctionId, paymentIntentId, staffId, now)`

- [ ] Failing tests (nested):
  - shared gates as S3a (not waiting, busy, no earlier charge), lease released on every decline.
  - `when the supplied id is not the picked earlier charge`: 409 `charge_not_adoptable`.
  - `when the charge is not succeeded`, `when the amount differs`, `when it is partly or fully refunded`: 409 `charge_not_adoptable`.
  - `when the charge is disputed but otherwise sound`: succeeds (the one override). `db.markPaid` called with `paymentIntentId`, `amountCents: winner.amountCents`, `proofDeadlineAt: proofDeadline(raceDate)`; notifier called with `'paid'`; audit line `action=adopt`.
  - `when markPaid reports another writer`: 409 `settlement_not_waiting`, error log `settlement_cas_lost_after_capture:` like the job.
- [ ] Implement by adding a pure `isAdoptableIgnoringDispute(intent, amount)` to `earlier-charge.ts` (with spec) and reusing the S3a gates through a private `loadWaiting(auctionId, now)` helper so both actions share one code path.

### Task S3b.2: controller route

- [ ] Test: `POST :auctionId/adopt-charge` 204, body validated, calls the usecase. Implement the route.
- [ ] Int spec: seed a waiting auction with a won-dispute-shaped snapshot via the stripe mock; adopt leaves a `CAPTURED` escrow row and outcome `AWAITING_PROOF`, one notification.
- [ ] Manual test mode: after the won dispute from S1.2, call adopt on a `PAYMENT_PENDING` test auction.
- [ ] Stage. Suggested commit: `feat(settlement): staff endpoint to adopt a verified earlier charge`.

---

## Slice S4: runbook and README

- [ ] `docs/runbooks/payment-job-alerts.md` settlement section: replace "Escalate to engineering for unadoptable" with a decision table: refunded or lost dispute or other amount -> `fail-payment`; won dispute verified in Stripe -> `adopt-charge`; open dispute -> wait (deadline will fail it), or `fail-payment` if the bidder should be dropped now; `processing` -> wait, the deadline handles it; always check Stripe for money held before and after. Add SQL to list waiting auctions (`outcome = 'PAYMENT_PENDING' AND settlement_attempts >= 1` ordered by `close_at`), the two curl examples with a staff token, and the 409 code meanings.
- [ ] README: one line under the staff API list for the two endpoints.
- [ ] Stage. Suggested commit: `docs(settlement): runbook for settlements waiting on an earlier charge`.

## Self-review notes

- Spec sections 3 to 6 map to S1, S2, S3a/S3b. Section 9 decisions are implemented as written.
- Types used across tasks: `IntentSnapshot.createdAt`, `earlierChargeWaitDeadline`, `classifyEarlierCharge`, `releaseLease`, `findOutcome`, `ResolveStuckSettlementUsecase.fail/adopt`.
- Risks to flag to the builder: the fixture sweep in S2.1 touches many specs; `claim` bumps `settlementAttempts` on every staff action; verify HTTP mapping for the new 409 codes before writing tests.
