# HYR-74: bounded wait, alert code and staff exit for settlements stuck on an earlier close charge (design)

Ticket: HYR-74. Builds on HYR-71 (earlier-charge lookup, `processing` wait), HYR-73 (reconciliation sweep), HYR-25 (job monitor and runbook `docs/runbooks/payment-job-alerts.md`). The Linear issue body was not fetched (the Linear tools were not available to the planning agent); scope below comes from the dispatch summary. Re-check it against the ticket before building.

Status: draft. The user pre-approved every recommendation; open questions are answered in section 9 with a recommendation, none are blocking.

## 1. What exists today

Verified in the repo:

| Fact | Where |
|---|---|
| An auction in `PAYMENT_PENDING` is retried by the settle job each minute while its lease is free. Every deferral keeps it `PAYMENT_PENDING`. | `settle-auctions.usecase.ts`, `settle-auctions.usecase.db.ts` `findPending` |
| For a bid with a pinned card, settlement lists the customer's close charges for that bid before charging (`findCloseCharges`) and picks one (`pickEarlierCharge`). | `resolveEarlierCharge` |
| Adoptable: `succeeded`, same amount, `refundedCents === 0`, not disputed. Then the auction is marked paid. | `earlier-charge.ts` `isAdoptable` |
| `requires_action` goes to the SCA path. `requires_payment_method` and `canceled` fail the bid (runner-up fallback). | `resolveEarlierCharge` |
| Everything else returns `pending`: `processing` (log `warn`, free text only), and unadoptable (`succeeded` but refunded, disputed or other amount; `requires_capture`; `other`), which logs `settlement_earlier_charge_unadoptable:` at error. | `resolveEarlierCharge` |
| A fresh charge that returns `processing` also returns `pending`, logged as free text. | `chargeSavedCard` |
| Runner-up fallback refuses once `raceDate <= now` and then marks `PAYMENT_FAILED`. | `runner-up-fallback.ts` |
| `IntentSnapshot` has no creation time. `disputed` is `true` when a charge exists and Stripe's `disputed` is not `false` (fail-closed). | `stripe-gateway.ts`, `stripe.adapter.ts` `toIntentSnapshot` |
| HYR-25 monitor already raises `settlement_stuck` (`PAYMENT_PENDING` more than 1 h after close) and `settlement_attempts_high` (3 or more attempts) from the database. | `job-health.signals.ts` |
| Staff APIs use `StaffGuard` (no roles) and `CurrentStaffId`. No staff API touches settlement. | `staff-proof-review.controller.ts` |

## 2. Problem

1. **No deadline.** A waiting auction stays `PAYMENT_PENDING` forever, past the race date. The bidder never gets an answer and no runner-up is tried.
2. **No exit.** A refunded, disputed or other-amount charge never changes by itself. Only hand-edited SQL moves the auction. The runbook says "escalate to engineering".
3. **No stable alert code for the `processing` wait.** HYR-25 can alert on `job_alert code=settlement_stuck` after an hour, but a log-search rule for the wait itself has nothing to match.
4. **Won-dispute semantics undecided.** If Stripe keeps `disputed: true` on a charge after a dispute is won, the charge is treated as unadoptable and the auction waits.

## 3. Decision: does a won dispute keep `disputed: true`?

Recommendation: **assume yes, and keep today's behavior.**

- Stripe documents `Charge.disputed` as "whether the charge has been disputed". It describes that a dispute object exists, not that it is open. A dispute that ends `won` leaves the charge with `disputed: true` and a `dispute` object whose `status` is `won`. A dispute that ends `lost` also keeps `disputed: true`.
- **UNVERIFIED (S1):** no `sk_test` key or Stripe CLI was available when S1 was built, so the live test-mode check was skipped. Still pending.
- This was reasoned from the Stripe API reference and not verified against the live API in this session (no network, no SDK in the worktree). Verification step in the plan (slice S1): in test mode, create a charge with card `4000000000000259`, then resolve the dispute as won (evidence `winning_evidence`) and read `latest_charge.disputed` and `latest_charge.dispute.status`. If the result differs, only this paragraph and one unit test fixture change.
- Consequence: after a won dispute the charge waits until the deadline (section 5) or until staff act (section 6). Staff can adopt it.
- Do not auto-adopt on `dispute.status === 'won'` now. It needs an extra expand (`data.latest_charge.dispute`), a wider snapshot, and it is the money-risky direction (a "won" can be reopened for some networks, and adopting wrongly marks an unpaid auction paid). The case is rare. Revisit only if it shows up in production (follow-up F2).

## 4. Alert codes (slice S1)

Two stable snake_case codes, each a leading token in the message like the existing coded lines:

| Code | Level | Emitted when |
|---|---|---|
| `settlement_close_charge_processing` | warn | A close charge (fresh or earlier) is `processing` and settlement waits. Carries auction id, bid id, intent id. |
| `settlement_earlier_charge_unadoptable` | error | Existing. Unchanged. Now also tells the reader the deadline (S2) and the staff exit (S3). |
| `settlement_earlier_charge_wait_expired` | error | New in S2. The wait deadline passed and settlement failed the bid. Carries intent id and status so staff can check for money held. |

Why `warn` for `processing`: it is expected and normally clears within minutes; the page-worthy condition is the DB-derived `settlement_stuck`. A log rule on `settlement_close_charge_processing` is a lower-urgency channel. HYR-25 needs no code change: its database signals already cover a long `processing` wait, and its runbook catalog gets the new rows (S1 edits `docs/runbooks/payment-job-alerts.md`, sections 3 and 4).

Rejected: a new monitor signal `settlement_waiting_earlier_charge`. The monitor reads the database only and cannot see Stripe status, so it would duplicate `settlement_stuck`.

## 5. Wait deadline (slice S2)

Rule: settlement waits on an earlier close charge until **`min(charge created time + 72 h, race date)`**. After it, settlement stops waiting and fails the bid through the existing runner-up fallback (`fallBackFrom` with no failed charge). The fallback already marks `PAYMENT_FAILED` when the race has started, so past-race auctions end cleanly.

| Choice | Pick | Why |
|---|---|---|
| Anchor | Stripe PaymentIntent creation time (`IntentSnapshot.createdAt`) | Per bid, so a runner-up promoted later gets its own full window. `closeAt` fails that case (the runner-up would be past deadline at once). A new `waiting_since` column needs a migration and a write on every first deferral for no gain. |
| Length | 72 h | Close is 5 days before the race, so a 72 h wait leaves at least 2 days for a runner-up and their proof window. Card `processing` clears in minutes; 72 h is far beyond normal. Staff get three days after the `error` alert. |
| Cap | race date | Waiting past the race has no value. |
| Constant | `EARLIER_CHARGE_WAIT_HOURS = 72` in `auction-window.ts` beside `PAYMENT_ACTION_WINDOW_HOURS`, plus pure `earlierChargeWaitDeadline(createdAt, raceDate)` | Same place and style as `paymentActionDeadline`. |
| Fresh-charge `processing` | no deadline check | The charge was created seconds ago. The next attempt finds it through the lookup and applies the deadline. |

Risk accepted: at the deadline a `processing` charge could still succeed later, or an unadoptable `succeeded` charge holds money. The bid is failed anyway. The reconciliation sweep (HYR-73) flags a `succeeded` close charge with no `CAPTURED` row as a stray charge (log only, staff refund). `settlement_earlier_charge_wait_expired` is logged at error with the intent id and status so the runbook step is "check Stripe for money held". No auto-refund is added.

Notifications: the existing fallback notifier sends `handed_over` or `payment_failed`. No new message.

No schema change, no migration.

## 6. Staff exit (slices S3a, S3b)

Two staff endpoints under `@Controller('staff/settlements')` with `@UseGuards(StaffGuard)`:

| Endpoint | Body | Effect |
|---|---|---|
| `POST /staff/settlements/:auctionId/fail-payment` (204) | none | Treat the winner as not having paid: runner-up fallback, or `PAYMENT_FAILED`. For refunded, disputed (lost or open), other-amount and unexpected-status charges. |
| `POST /staff/settlements/:auctionId/adopt-charge` (204) | `{ paymentIntentId }` | Mark the auction paid with that charge (`CAPTURED` row, `AWAITING_PROOF`, bidder notified). For a won dispute, or a charge staff verified in Stripe. |

Safety rules (this is the money-sensitive part):

1. **Live re-check, never trust the database.** Each action loads the settlement, calls `findCloseCharges` again, and classifies the picked charge with the same pure function settlement uses (extracted in S3a to `earlier-charge.ts`: `classifyEarlierCharge`).
2. **fail-payment is allowed only when the classification is `needs_staff`** (unadoptable). If the charge is `processing` the answer is 409 `charge_still_processing`. If it is adoptable it is 409 `charge_not_failable` (the job will pick it up; staff must not fail a paid bid). No earlier charge found: 409 `no_earlier_charge`.
3. **adopt-charge is allowed only when** the supplied id equals the picked charge, status `succeeded`, amount equals the winning bid, `refundedCents === 0`. The `disputed` flag is the one check it overrides. Anything else is 409 `charge_not_adoptable`.
4. **Lease.** The action takes the settlement lease (`claim`) so it cannot run beside the job. If held: 409 `settlement_busy`; staff retry in a minute.
5. **Outcome gate.** Auction must be `CLOSED` and `PAYMENT_PENDING`; otherwise 409 `settlement_not_waiting`. Unknown id: 404 `auction_not_found`.
6. **Same writers as the job.** adopt uses `markPaid` and the notifier; fail uses `RunnerUpFallback.fallBackFrom`. Their conditional updates make a lost race a no-op, reported as 409 `settlement_not_waiting`.
7. **Audit.** One log line per action: `settlement_staff_action action=<adopt|fail> auction=<id> staff=<staffId> intent=<id>` at `warn`. No table (follow-up F3). No email, amounts or card data.
8. No roles: matches HYR-29/HYR-33 (any authenticated staff member). Flagged in the report as a risk: both endpoints move money state. Role gating is a staff-auth ticket.

Listing: no list endpoint. Staff find waiting auctions from `job_alert code=settlement_stuck` and the runbook's SQL. A `GET /staff/settlements/waiting` is follow-up F4 only if the SQL proves clumsy.

Architecture: new usecase `usecases/resolve-stuck-settlement/` (`resolve-stuck-settlement.usecase.ts`, controller and module beside it, DTOs under `dto/`). The controller calls the usecase directly. That is a deliberate exception to controller to service to usecase: no service owns settlement for staff, and a delegate service would be a pure pass-through. If the user prefers strict layering, add `SettlementStaffService` (about 25 lines).

DB: the usecase needs `claim`, `loadSettlement`, `markPaid` from `SettleAuctionsUsecaseDb` plus fallback. Per the usecase convention, own-db extraction is preferred. Interim shortcut, stated explicitly: the usecase depends on the exported `SettleAuctionsUsecaseDb` (and `RunnerUpFallback`, `SettlementNotifier`) from `SettleAuctionsModule` rather than a copy, because `claim` and `loadSettlement` are entangled with `settlementSelect` and private helpers used by the job and the fallback, and the settlement path is hardened. Candidate for a cleanup pass (F5). `claim` already filters `CLOSED` and `PAYMENT_PENDING`, so no outcome-lookup method is needed.

Lease release on 409 after claim: the usecase releases the lease it took when it declines to act (new db method `releaseLease(auctionId)`, conditional on outcome `PAYMENT_PENDING`), so the job is not blocked for 5 min. `claim` increments `settlementAttempts`; acceptable (it only raises the existing alert counter by one per staff attempt).

## 7. Approaches considered

| | Deadline anchor | Staff exit | Verdict |
|---|---|---|---|
| A | `closeAt + N` | none, runbook SQL | Fails runner-up promotion (already expired). Rejected. |
| **B** | **Stripe intent created time, cap race date** | **two endpoints, live re-check** | **Chosen.** No schema change, per-bid anchor. |
| C | New `settlement_wait_since` column | two endpoints | Same behavior as B plus a migration and write path. Rejected (YAGNI). |
| D | B plus new outcome `PAYMENT_NEEDS_REVIEW` | staff list endpoint | Clearer state but enum migration, touches every outcome switch (jobs, monitor, notifications). Over scope. Follow-up if volume appears. |

## 8. Testing

Nested `describe('when ...')`, short `it` titles, per repo convention.

- Pure: `earlierChargeWaitDeadline` (72 h before race, race sooner, equal), `classifyEarlierCharge` (every row: adoptable, processing, requires_action, failed, needs_staff, none).
- Settlement usecase: processing log code on fresh and earlier charges; wait before deadline stays `pending`; after deadline for processing, refunded, disputed, other amount fails the bid with the expired log; after race date ends `PAYMENT_FAILED`; fresh `processing` never checks the deadline.
- Adapter: `createdAt` mapped from `intent.created`.
- Staff usecase: each 409 and 404, lease held, lease released on decline, adopt success (markPaid args, notifier called), fail success (fallback called with null failed charge), lost race, staff id in the audit line, disputed override only.
- Controller: guard present, param validation, 204 and error mapping; token isolation spec lists the new routes (existing `token-isolation.spec.ts` pattern).
- Integration (existing int config): a `PAYMENT_PENDING` auction past deadline fails over to the runner-up; a staff adopt leaves `CAPTURED` + `AWAITING_PROOF`.
- Manual in Stripe test mode: refund a close charge and run fail-payment; won-dispute verification from section 3.

## 9. Open questions, answered

| Q | Recommendation |
|---|---|
| Won dispute keeps `disputed: true`? | Yes assumed, verify in test mode (S1). Waits, then staff adopt or deadline. No auto-adopt. |
| Deadline length and anchor | 72 h from intent creation, capped at race date. |
| What happens at the deadline | Fail the bid via runner-up fallback. Money held is left to the reconciliation sweep, with an error log naming the intent. |
| Auto-refund at deadline | No. Refund paths stay manual in Stripe. |
| New outcome or column | No. |
| Strict controller to service to usecase | Controller calls usecase directly (documented exception, 25-line change if user disagrees). |
| Roles for the staff endpoints | None, like HYR-29/33. Risk noted. |
| List endpoint, audit table | Follow-ups. |

## 10. Size and slices

| Slice | Layer / actor | Content | Est. lines | Depends on |
|---|---|---|---|---|
| S1 | backend, system job, docs | alert codes, runbook rows, dispute verification note | ~150 | none |
| S2 | backend, system job | `createdAt` on snapshot, deadline helper, settle change, tests | ~420 | S1 |
| S3a | backend, staff | `classifyEarlierCharge` extraction, usecase skeleton, `fail-payment`, controller, module, lease release | ~600 | S2 |
| S3b | backend, staff | `adopt-charge` | ~300 | S3a |
| S4 | docs | runbook staff steps, README | ~100 | S3b |

All backend, no frontend, no schema. Slices are sequential: they share `resolveEarlierCharge` and `earlier-charge.ts`. S1 and the docs of S4 could be merged if the reviewer prefers fewer PRs.

## 11. Security sensitivity

High for S3a and S3b: authenticated staff endpoints that change payment state and mark money received. Mitigations are section 6 rules 1 to 7. Medium for S2: auto-failing a bid while Stripe might still capture. Low for S1.

## 12. Follow-ups (own tickets)

F1 role gating for money-affecting staff endpoints. F2 auto-adopt won disputes (only if seen). F3 audit table for staff actions. F4 waiting-settlements list endpoint. F5 give the staff usecase its own db class. F6 run the S2 deadline against a real stuck charge in test mode and tune the 72 h.
