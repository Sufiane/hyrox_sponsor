# HYR-75: Wire SCA recovery and keep the bid when cancelling a requires_action intent fails - Design Spec

Status: draft, decisions marked "recommended" await user confirmation (section 8). Date: 2026-12-12. Linear: HYR-75 (branch `hyr-75`, based on `origin/main` at `e6a4d98`).
Plan: `docs/plans/2026-12-12-hyr-75-wire-sca-recovery.md`.
Builds on: HYR-70 (`2026-12-05-hyr-70-sca-recovery-design.md`, decisions D1-D13 stay valid unless this spec says otherwise), HYR-71 (`2026-12-07-hyr-71-payment-reconciliation-design.md`, reuse of an earlier close charge), HYR-73 (reconciliation sweep), HYR-69 (runner-up fallback).

## 1. Problem

Two defects, one root cause: HYR-70 slices A, B and D merged dormant and slice C (switch-on) never did.

1. Unreachable state. `SettleAuctionsUsecaseDb.markActionRequired` has no caller. `chargeSavedCard` in `settle-auctions.usecase.ts` still turns `authentication_required` into `discardIntent` + `failed`, so `AuctionOutcome.PAYMENT_ACTION_REQUIRED`, the resolver (`ResolvePaymentActionsUsecase`) and the widened CAS predicates can never run.
2. Unsafe discard. `discardIntent` catches a failed `cancelHold`, logs it and returns. The caller then reports `failed`, so the bid goes `PAYMENT_FAILED` and `RunnerUpFallback` can promote a runner-up while the first intent is still `requires_action`. Today nobody can reach that intent. Once the HYR-70 session endpoint hands out the client secret, the first bidder could authenticate and pay while the runner-up is also charged: two payers for one zone.

## 2. Verified state of main (not assumed)

| HYR-70 slice | Status on main | Evidence |
|---|---|---|
| A: `authentication_required` outcome + `retrieveRecoveryIntent` | merged (PR #68) | `CardCharge`, `stripe.adapter.ts` `chargeRefusal`, `RECOVERY_INTENT_STATUSES` |
| B: enum, columns, `markActionRequired`, widened CAS | merged (PR #69) | `settleableOutcomes` in settle db; `markPaid`, `markPaymentFailed`, `handOver` clear the columns |
| D: resolver + tick wiring | merged (PR #70) | `resolve-payment-actions/` usecase, db, module, int specs |
| E: recovery token + session endpoint | NOT built | no `PaymentRecovery*`, no `/payment-recoveries` |
| F: web `/pay/[token]` page | NOT built | `web/src/routes` has no `pay` |
| C: switch-on (env, link, template, settle transition) | NOT built | no `PAYMENT_RECOVERY_BASE_URL`, no `action_required` outcome; `markActionRequired` zero callers |
| Stripe spike (HYR-70 D3) | NOT run | memory note: no `sk_test` key at the time; PI reusability after off-session SCA failure unverified |

What HYR-71 and HYR-73 changed since the HYR-70 plan:

- HYR-71 added a second discard site: `resolveEarlierCharge` cancels an earlier close charge found in `requires_action` and returns `failed`. That is the "crash between create and `markActionRequired`" case, and it has the same unsafe swallowed cancel.
- HYR-73 `decide-reconciliation.ts` already treats `PAYMENT_ACTION_REQUIRED` as a collecting outcome (`COLLECTING`), so a waiting `requires_action` PI is not flagged as a stray. No change needed.
- `stripe.adapter.ts` `chargeSavedCard` no longer cancels an `authentication_required` PI itself (slice A), so the usecase is the only place that decides.

## 3. Scope

In (HYR-75):

1. Fix the unsafe discard: a failed cancel defers settlement instead of failing the bid (all discard sites).
2. Switch-on: notification kind, link, env (HYR-70 slice C), and the settle transition into `PAYMENT_ACTION_REQUIRED`, including routing a HYR-71 earlier `requires_action` charge into the same state.

Out: the recovery token and session endpoint (HYR-70 slice E, prerequisite), the web page (HYR-70 slice F, prerequisite), the Stripe spike (prerequisite, section 6), failure-code capture (HYR-70 slice G), reminder email, `payment_intent.succeeded` fast path.

## 4. Design

### 4.1 Cancel failure defers (slice A)

`discardIntent` becomes `cancelIntent(...) : Promise<boolean>`: `true` when the PI is canceled (including Stripe saying it is already canceled), `false` when `cancelHold` rejects, after logging the error with auction, bid and PI ids. Both call sites map `false` to `{ outcome: 'pending' }`, which `settle` already turns into `'deferred'` (counted in `deferred`, lease untouched, retried after `SETTLEMENT_LEASE_MILLIS`).

Why defer is safe and self-healing: the next attempt calls `findCloseCharges` (HYR-71). If the bidder authenticated in the meantime the PI is `succeeded` and `isAdoptable` pays the auction. If it is still `requires_action`, the cancel is retried. If Stripe is down, nothing moves. The bid stays `WON`; no escrow row, no fallback, no notification.

Failure mode and its bound: a cancel that fails forever keeps the auction `PAYMENT_PENDING`; the HYR-25 alert (older than 1 h) is the backstop. No retry cap (Q5).

The adapter's own swallowed cancel for statuses other than `requires_action` (`stripe.adapter.ts`, "ended in status ... canceling it") is left alone: those PIs are `requires_payment_method`/other, never handed to a bidder.

### 4.2 Transition into the waiting state (slice C2)

`chargeSavedCard` maps a charge `authentication_required` to a new `Collection` member `{ outcome: 'action_required', paymentIntentId }`, unless recovery cannot run:

| Condition | Result |
|---|---|
| `raceDate <= now` | cancel the PI (defer if the cancel fails, 4.1), then `failed` with that PI id. Same as today. |
| recovery disabled (Q2, if adopted) | same as the row above |
| otherwise | `action_required` |

`settle` handles `action_required`: `db.markActionRequired({ auctionId, paymentIntentId, deadlineAt: paymentActionDeadline(now, raceDate) })`, then `notifier.notify(auctionId, bidId, 'action_required')`. Lost CAS: `already_settled`, `warn`, no notification. Result `'action_required'`; `SettleTotals.actionRequired` counts it. A throw in either step is a deferred settlement as today; a throw in the notifier cannot happen (HYR-68: never rejects).

Ordering rule: the transition commits before the email is sent, so a link is never mailed for a state that was not written. A crash between commit and email loses that one email (at-most-once, HYR-68 stance); the bidder's window then expires into the fallback. Accepted.

HYR-71 `earlier.status === 'requires_action'` site: if the race has not started it also returns `action_required` with the earlier PI (reuse, no cancel), otherwise 4.1 applies. Recommended (Q3): without it a crash after PI creation turns a recoverable SCA into a failed bid.

Window: `paymentActionDeadline(now, raceDate) = min(now + 24 h, raceDate)`, `PAYMENT_ACTION_WINDOW_HOURS = 24` in `auction-window.ts` (HYR-70 D5, already approved).

### 4.3 Link and message (slice C1)

Unchanged from HYR-70 D11 apart from Q2. New kind `settlement_action_required_bidder`; `settlementMessages('action_required', ctx)` returns one bidder message with amount, deadline in the race timezone and `${PAYMENT_RECOVERY_BASE_URL}/pay/<token>`; never sent to the athlete. `SettlementNotifier.notify` issues the token through `PaymentRecoveryTokenService` (slice E) with the stored deadline. The logging adapter redacts `/pay/<token>` in production.

### 4.4 Statuses and API shape

- No new status, enum value or column: `PAYMENT_ACTION_REQUIRED`, `paymentActionDeadlineAt`, `paymentActionIntentId` exist.
- No new endpoint in HYR-75. The only public API (`POST /payment-recoveries/session`) is slice E.
- New internal shapes: `Collection`/`SettlementResult` `'action_required'`, `SettleTotals.actionRequired`, `SettlementOutcome` `'action_required'`, `NotificationContext.actionDeadlineAt`, notification kind above. The lifecycle log line gains `actionRequired` (same shape, one more field).
- Bid status unchanged: the winner stays `WON` while waiting (single-WON index holds).

## 5. Testing

- Slice A (unit): cancel rejects at the `authentication_required` site and at the earlier-`requires_action` site -> `deferred`, no `markPaymentFailed`/`handOver`/fallback, error logged with ids; cancel resolves -> unchanged `failed` behaviour; next-attempt adoption when the PI turned `succeeded`.
- Slice C1: env validation (URL, trailing slash), template content, notifier issues token with the stored deadline and never logs it, logging redaction on/off.
- Slice C2 (unit): transition, `raceDate <= now`, lost CAS, throw, earlier-charge reuse, totals; window helper (24 h, capped at race date). Integration: close with expired hold and a fake gateway answering `authentication_required` -> `PAYMENT_ACTION_REQUIRED`, bid `WON`, columns set, one message; then chain the existing resolver cases (paid, expired -> fallback, expired -> terminal).
- Gate per slice: `npm run verify:fast`, plus `npm run test:integration` when Postgres (5435) is up.

## 6. Risks

- Stripe spike (HYR-70 D3) unrun: if the failed PI is not reusable with `confirmCardPayment`, HYR-70 D2 flips to option (b) (new on-session PI) and slices E and C2 change. Run it before slice E starts; it is a hard gate for C2.
- Switch-on before E and F ships emails with dead links and turns today's immediate fallback into a 24 h wait that always ends in the fallback: strictly worse than now. Order, not code, prevents it (or the Q2 switch).
- Athlete waits up to 24 h longer per SCA winner (HYR-70 Q3: not told).
- Duplicate payer window is closed by 4.1 only if every discard site is covered; the plan includes a grep gate so a future `cancelHold(...).catch(` swallow in settlement code fails review.

## 7. Size and split

Own scope about 900 lines with tests, backend only, system job + email, no public actor. Over the 800 cap, so three PRs; prerequisites E and F belong to HYR-70 and are not in this count.

| Slice | Layer | Content | Est. lines | Depends on |
|---|---|---|---|---|
| A | backend, settlement | cancel failure defers (both sites) | ~150 | none, mergeable now |
| C1 | backend, notifications | env, template, notifier + token wiring, log redaction | ~350 | E |
| C2 | backend, settlement | transition, window helper, earlier-charge routing, counters, int spec | ~400 | A, C1, spike, F live |

Prerequisites (HYR-70, not HYR-75): E ~600 (backend, public), F ~350 (web), spike (no code).

## 8. Open questions (recommendation in brackets)

- Q1 Scope. HYR-75 = A + C1 + C2; E and F stay separate HYR-70 slices and must exist as tickets [confirm; Linear could not be read from this session, check that HYR-70 slices E and F have tickets and owners].
- Q2 Gate. HYR-70 D11 made `PAYMENT_RECOVERY_BASE_URL` required. Alternative: optional, and recovery is off when unset, so C2 can merge any time and ops can disable recovery without a deploy [recommend optional: ~20 lines, removes the ordering hazard; cost is one permanent extra branch in settle].
- Q3 Earlier-charge `requires_action` reuse (4.2) [yes].
- Q4 Run the Stripe spike before E [yes, needs an `sk_test` key].
- Q5 Cancel failure retries without a cap, alert via HYR-25 [yes; alternative is a terminal "needs staff" flag after N attempts, more schema].
- Q6 Slice A ships alone first, before E exposes any client secret [yes].
