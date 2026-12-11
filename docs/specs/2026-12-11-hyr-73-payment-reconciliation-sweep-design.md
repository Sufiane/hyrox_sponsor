# HYR-73: Payment reconciliation sweep and payment_intent webhooks - Design Spec

Status: DRAFT for user confirmation. The design itself was approved in the HYR-71 spec on 2026-12-07 (all recommended options). This spec records only what changed when the work moved to HYR-73.
Linear: HYR-73 (branch `hyr-73`, stacked slices `hyr-73-a` to `hyr-73-d`). Plan: `docs/plans/2026-12-11-hyr-73-payment-reconciliation-sweep.md`.
Parent design: `docs/specs/2026-12-07-hyr-71-payment-reconciliation-design.md`. Its sections 1 to 4 (decisions D1 to D8, gateway port, reconcile module, decision table 4.3, races 4.4) and section 8 (risks) apply unchanged, except for the deltas below. Do not restate them here; read that file first.
Out of scope: HYR-25 (alerts), finishing HYR-70 wiring, staff refund runbook, transfer and refund reconciliation.

## 1. What HYR-73 builds

| Area | Result |
|---|---|
| Sweep | Hourly task lists PaymentIntents created 8 days to 15 minutes ago, runs each through one shared decision, cancels orphan and superseded bid holds, repairs missing `VOIDED` rows, logs the rest |
| Webhooks | Platform handler for `payment_intent.succeeded`, `.canceled`, `.payment_failed`; first two retrieve the live intent and run the same decision, the third only logs |
| Staff signal | Stray and duplicate charges logged at `error` with stable `payment_reconciliation_*` codes. No automatic refund, no charge, no capture, no outcome change |

## 2. State of the code at 2026-12-11 (verified)

| Claim in the ticket | Finding |
|---|---|
| HYR-71 "already merged/landed" | **Not on `main`.** HYR-71 is one commit, `26dedae`, on local branch `hyr-71` only (checked out in another worktree, no PR). `HEAD` of this workspace (`cbe3f3a`, includes merged #96, #97, #98) does not contain `IntentSnapshot`, `findCloseCharges`, the `processing` charge outcome or the deleted `hasActiveAuthorization`. |
| HYR-73 needs `IntentSnapshot.origin` | Yes. On `hyr-71` the snapshot is `{ id, status, amountCents, refundedCents, disputed }`; `origin` and `intentOrigin()` are deliberately deferred to HYR-73. |
| PR #97 (HYR-15) conflicts with the adapter slices | Resolved: #97 is merged and already in `HEAD`. Rebasing `hyr-71` onto `main` is the only textual conflict left, and it is HYR-71's. |
| Escrow ledger shape | `@@unique([stripePaymentIntentId, type])`, types `AUTHORIZED VOIDED CAPTURED REFUNDED FAILED`. `recordVoided` already uses `createMany skipDuplicates`. #96 and #97 now write `REFUNDED` rows; the decision table already ignores them (a refunded intent that has a `CAPTURED` row, or is refunded in full, is "nothing"). |
| Webhook plumbing | `StripeEventHandlerRegistry` is exported by `StripeModule`; `SetupIntentSucceededHandler` is the pattern (self-register on init, ignore `accountId != null`). `StripeWebhookService` insert/claim/release lease is reused unchanged. |
| HYR-70 | `markActionRequired` still has no caller. `PAYMENT_ACTION_REQUIRED` is already treated as "collecting" in the decision table, so nothing changes. |
| Stripe read-after-write on `paymentIntents.list` | Still unverified. The sweep does not depend on it (15 minute minimum age), but settlement's `findCloseCharges` does. Carried as a manual gate in slice A (same endpoint, same test key). |

## 3. Deltas from the HYR-71 design

### R1: stacking base

HYR-73 stacks on `hyr-71`, not `main`. Slice A cannot start until `hyr-71` is either merged or used as the base branch. If `hyr-71` is rebased or amended, slice A must be rebased too. The coordinator picks one (see section 6, question Q1).

### R2: `IntentSnapshot` gains `origin`

`IntentSnapshot` keeps `disputed` (added by HYR-71) and gains `origin: IntentOrigin` exactly as in the HYR-71 spec 4.1. The decision function does not read `disputed`: a disputed intent that is refunded in full or captured is "nothing"; any other succeeded intent is flagged anyway. It stays on the type because settlement uses it.

Adding `origin` changes every `IntentSnapshot` literal and every `toEqual` against one in HYR-71's specs (`earlier-charge.spec.ts`, `settle-auctions.usecase.spec.ts`, `stripe.adapter.spec.ts`). Slice A updates them with `origin: { kind: 'unknown' }`, or `close_charge` where the metadata is real. No behavior change in settlement.

### R3: slice sizes

The HYR-71 plan estimated PRs 3 to 6 at about 500, 550, 420 and 250 lines. Slice A grows by about 60 for `intentOrigin` and the test fixture churn in R2. Total about 1,780 lines; four slices, each under the 800 cap.

### R4: deploy order

1. Merge slices A to C. The sweep is live (`PAYMENT_RECONCILIATION_ENABLED` defaults to `true`). Turn it off with `false` if the first runs cancel something unexpected; first run is the real validation of the ownership check.
2. Merge slice D, deploy it, then subscribe the three events on the platform endpoint, test mode first, then live. Subscribing earlier would have Stripe retry into an unhandled type (recorded and acknowledged, harmless, but lost for reconciliation).
3. A restricted Stripe key needs read access to PaymentIntents and Charges.

### R5: first-run behavior to expect

The first sweep after deploy scans up to eight days of history and logs every existing stray, unknown or orphan intent at once. This includes test-mode leftovers if live and test ever shared a database. Slice C's README paragraph says so, and the PR description tells the reviewer to read the first run's totals before enabling in live.

## 4. Decisions made without user input (confirm)

| Id | Decision | Why |
|---|---|---|
| J1 | Keep the HYR-71 D1 to D8 decisions as approved; no re-grilling | The user approved them 2026-12-07; nothing in the code since contradicts them |
| J2 | Four stacked slices `hyr-73-a` to `d` with the HYR-71 plan's PR 3 to 6 content, after a docs commit on `hyr-73` | Each slice is one layer (backend), one actor (system job), under the cap; matches the HYR-12 and HYR-64 stack practice |
| J3 | Delta plan that reuses HYR-71 plan Tasks 4 to 9 for code, with a per-task correction list | The code blocks there are reviewed and consistent with the approved spec; copying 1,000 lines into a second file would drift |
| J4 | `payment_intent.payment_failed` is logged (`warn`) and not reconciled | HYR-71 D6. Declines are handled synchronously by their caller and no path leaves an authorized hold that later "fails" |
| J5 | Manual Stripe list check is a gate in slice A, not a precondition for planning | Needs a test key; it protects HYR-71's settlement, not this ticket's sweep |
| J6 | Branch renamed from `west-monroe/hyr-73-ticket` to `hyr-73` before any push | User branch naming rule; renaming after a PR exists closes it |

## 5. Testing

As HYR-71 spec section 5, plus: after R2, one adapter test per origin kind (`bid_hold` with all four marks, `close_charge`, a hold missing `attemptId`, a manual-capture intent without metadata, malformed ids), and an assertion that `findCloseCharges` now reports `origin.kind === 'close_charge'`.

## 6. Open questions for the coordinator

| Id | Question | Recommendation |
|---|---|---|
| Q1 | `hyr-71` is unmerged. Base `hyr-73` on it, or wait for it to merge to `main`? | Base on `hyr-71` now (create `hyr-73` from it) and rebase onto `main` after it merges. Waiting blocks the whole ticket for a one-commit dependency. |
| Q2 | Is it acceptable that stray and duplicate charges are only in logs until HYR-25 exists? | Yes (HYR-71 section 8). Unchanged. |
| Q3 | Confirm J1 to J6 | See table above. |
