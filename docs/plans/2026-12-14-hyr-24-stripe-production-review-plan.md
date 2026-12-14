# HYR-24 Stripe production review - implementation plan

Spec: `docs/specs/2026-12-14-hyr-24-stripe-production-review-design.md`. Checklist for non-code items: `docs/runbooks/stripe-launch-checklist.md`.

For agentic workers: use superpowers:subagent-driven-development or superpowers:executing-plans. TDD per task (test first, see it fail, implement, see it pass). Follow repo conventions: hexagonal `*.db.ts` / `*.service.ts` split (usecase folders where a usecase exists), explicit return types, no single-letter names, brace every `if`, blank line before `if/for/while/return/throw`, `readonly` constructor params, snake_case error codes with the readable detail in a `Logger` line, no barrel files, numeric separators on 5+ digit literals, nested `describe` per condition with `when ...` titles, no comments unless the why is non-obvious, exact-pinned deps (this plan adds none). Commits are conventional commits. Stage and stop before committing (user runs `/crit`).

This plan deliberately lists tasks, files, test cases and signatures rather than full code; the spec holds the decisions.

## Ticket split (read this first)

Estimate includes tests and docs. Cap 800. All slices are backend or docs, one actor each, independently mergeable.

| Slice | Branch | Scope | Layer / actor | Est. lines | Depends on |
|---|---|---|---|---|---|
| S0 | hyr-24 | spec, plan, launch checklist (this PR) | docs | about 600 | none |
| S1 | hyr-24-a | `STRIPE_MODE` boot guard, webhook `livemode` drop, api-version warn | backend, config + stripe | 250 | S0 |
| S2 | hyr-24-b | `charge.dispute.*` webhook handler, coded logs | backend, auctions/webhooks | 300 | S1 (same `StripeEvent` type and gateway file) |
| S3 | hyr-24-c | payout gate on refunded/disputed charge | backend, payout usecase | 300 | S2 (dispute status port reused) |
| S4 | hyr-24-d | Connect readiness reconcile sweep (HYR-55) | backend, connect + auctions task | 350 | S0, parallel with S1-S3 |
| S5 | hyr-24-e | `settlement_hold_fallback_charge` log code | backend, settle usecase | 80 | S0, parallel |
| S6 | hyr-24-f | `npm run stripe:smoke` sandbox script | backend tooling | 350 | S1 (reads `STRIPE_MODE`), S3 (dispute status mapping to check) |
| S7 | hyr-24-g | runbook and README updates (restricted key list, disputes, mode env, alert rules) | docs | 250 | S1-S6 |

Total about 2,100 with S0; code slices alone about 1,700. Build order: S1 -> S2 -> S3 -> S6 -> S7, with S4 and S5 in parallel from the start. Branch chain: S1-S3, S6, S7 stacked linearly; S4 and S5 branch from S0 and rebase onto main as each merges. Each slice references `HYR-24` in the PR body; Linear sub-tickets are the coordinator's call.

Frontend: none. Backend work is not splittable into backend-builder vs frontend-builder; dispatch a single backend builder, sequential for S1-S3, S6, S7 and parallel-able for S4 and S5.

## Slice S0 - docs

Files: this plan, the spec, `docs/runbooks/stripe-launch-checklist.md`. No code. Commit: `docs(stripe): add hyr-24 production review spec, plan and launch checklist`.

## Slice S1 - mode guard (F1, D1)

Files:
- Modify `src/config/env.validation.ts`: add `STRIPE_MODE` (`IsIn(['test', 'live'])`, required). In `validateEnv`, after the existing secret checks, fail with `stripe_mode_mismatch` when the key prefix mode differs. Pure helper `stripeKeyMode(key: string): 'test' | 'live' | null` in `src/common/stripe-mode.ts` (no logging, throws nothing, returns null for an unknown prefix which then fails the check).
- Modify `src/stripe/stripe-gateway.ts`: `StripeEvent` gains `livemode: boolean` and `apiVersion: string | null`.
- Modify `src/stripe/stripe.adapter.ts` `constructWebhookEvent`: map the two fields from the Stripe event.
- Modify `src/stripe/webhooks/stripe-webhook.service.ts`: after signature check and before `insertIfNew`, if `event.livemode !== (mode === 'live')` log warn `stripe_event_mode_mismatch` with id and type, return (200). Mode comes from `ConfigService`. If `event.apiVersion` differs from `STRIPE_API_VERSION` log warn `stripe_event_api_version_mismatch` once per distinct version per process (a `Set` field), then continue.
- Modify `.env.example` (`STRIPE_MODE=test` with a one-line pointer to the runbook), `README.md` env table.
- Tests: `src/common/stripe-mode.spec.ts`; `src/config/env.validation.spec.ts` cases; `stripe-webhook.service.spec.ts` cases; adapter spec for the new event fields.

Tasks:
1. Failing tests for `stripeKeyMode` (`sk_test_`, `rk_test_`, `sk_live_`, `rk_live_`, other -> null). Implement.
2. Failing env validation tests: `when STRIPE_MODE is test and the key is sk_live_` rejects `env_invalid`; `when STRIPE_MODE is live and the key is rk_live_` accepts; `when STRIPE_MODE is missing` rejects; `when the key prefix is unknown` rejects. Implement.
3. Failing webhook service tests: `when the event livemode disagrees with STRIPE_MODE` returns without inserting or dispatching; `when api version differs` dispatches and warns once across two events. Implement, extend `StripeEvent`, adapter mapping.
4. Update fixtures that build `StripeEvent` or env (grep `STRIPE_SECRET_KEY` in specs). Run `npm run verify:fast`.

Deploy note for the PR body: `STRIPE_MODE` must be set in every environment before this merges, or boot fails (same rule as HYR-1).

Commit: `feat(stripe): require stripe mode and drop webhook events from the other mode`.

## Slice S2 - chargeback webhooks (F2, D2)

Files:
- Extend `src/stripe/stripe-gateway.ts`: `DisputeSnapshot = { id: StripeDisputeId; paymentIntentId: StripePaymentIntentId | null; amountCents: Cents; status: DisputeStatus; evidenceDueBy: Date | null; reason: string }`, `DisputeStatus = 'open' | 'won' | 'lost' | 'other'`; `abstract retrieveDispute(id)`.
- Modify `src/common/stripe-ids.ts` and `stripe-ids.spec.ts`: `StripeDisputeId` (`dp_` prefix; also accept `du_`? no, only `dp_`; check with the validating constructor pattern already used).
- Modify `src/stripe/stripe.adapter.ts`: `retrieveDispute` using `disputes.retrieve`, status map (`needs_response`, `under_review`, `warning_*` -> `open`; `won`; `lost`; else `other`). Brand ids at this boundary.
- Create `src/auctions/charge-dispute.handler.ts`, same shape as `payment-intent.handler.ts` (extends `StripeEventHandler`, registers in `onModuleInit`, `handles` `charge.dispute.created|updated|closed`, platform channel only). It re-reads the dispute from Stripe by id (never trusts the payload), resolves the escrow row by payment intent via a new narrow `ChargeDisputeDb` (`findAuctionByPaymentIntent(pi)` returns auction id, outcome, `stripeTransferId` presence) and logs:
  - `stripe_dispute_opened` (error) on `created`: dispute id, auction id or `unknown`, amount, reason, `evidence_due_by`, `already_paid_out=true|false`.
  - `stripe_dispute_closed` (error when `lost`, log when `won`).
  - `updated` logs at debug only unless status changed to `lost`.
  - Unknown payment intent (not in our DB): log `stripe_dispute_unmatched` warn, return.
- Modify `src/auctions/auctions.module.ts` to provide the handler and db.
- Tests: adapter status map; handler spec per event type and per condition (`when the auction is already paid out`, `when the payment intent is unknown`, `when the channel is connect`); db unit spec; int spec for `findAuctionByPaymentIntent` only if the existing pattern requires one for new db files (follow neighbours).

Tasks (TDD each): 1 id brand; 2 gateway port + adapter + status map; 3 db; 4 handler + module wiring; 5 `verify:fast`.

Does not change any money behavior. Commit: `feat(stripe): log chargeback events from charge.dispute webhooks`.

## Slice S3 - payout gate on charge state (F3, D3)

Files:
- Modify `src/stripe/stripe-gateway.ts`: `IntentSnapshot` gains `dispute: DisputeStatus | null`; adapter `retrieveIntent` expands `latest_charge.dispute`... (if the expansion path is not available for the pinned API version, fall back to `disputes.list({ payment_intent })`; S6 verifies which one works). `disputed: boolean` stays for existing callers (earlier-charge logic) so this slice does not change settlement behavior.
- Modify `src/auctions/usecases/payout-auctions/payout-auctions.usecase.ts`: after the eligibility check and before `resolveTransfer`, when `target.attempt` is any value and no transfer exists yet, call `this.stripe.retrieveIntent(captured.paymentIntentId)`. If `refundedCents > 0`: log error `payout_blocked_charge_refunded`, `db.releaseClaim`, return `'ineligible'`-equivalent new outcome `'blocked'` (count under `deferred`). If `dispute` is `open` or `lost` (or `disputed && dispute === null`, fail closed): `payout_blocked_charge_disputed`, same handling. `won` or no dispute: proceed.
  The `findTransferForAuction` reuse path stays first for `attempt > 1`: an existing transfer must still complete the auction, so the check runs only when no existing transfer was found.
- Modify `src/job-health` only if a new alert code needs the probe list; the log codes are enough, so no probe change (they surface through `payout_stuck` after 24 h; add both codes to the runbook table in S7).
- Tests (`payout-auctions.usecase.spec.ts`, new `describe`s): `when the charge was refunded`; `when the charge has an open dispute`; `when the dispute was lost`; `when the dispute was won` pays out; `when disputed is true but the dispute status is unknown` blocks; `when an earlier transfer exists` skips the check and completes; `when retrieveIntent throws` defers like any transient error. Extend the db int spec only if `releaseClaim` semantics change (they do not).

Tasks: 1 gateway snapshot field + adapter mapping tests; 2 usecase tests then change; 3 `verify:fast`.

Commit: `fix(payouts): hold the transfer when the charge is refunded or disputed`.

## Slice S4 - readiness reconcile sweep (F4, D4, HYR-55)

Files:
- Create `src/connect/usecases/reconcile-readiness/reconcile-readiness.usecase.ts`, `.usecase.db.ts`, `.module.ts` (usecase layer: it is one operation with its own query, follows the repo's usecase convention).
- Db: `findStale(now, limit, afterId)` returns athlete ids with `stripeConnectAccountId IS NOT NULL` and (`NOT (details_submitted AND payouts_enabled)` or `stripe_connect_synced_at IS NULL` or (`synced_at < now - 24h` and exists a `PROOF_APPROVED` auction for that athlete)), ordered by `stripe_connect_synced_at NULLS FIRST, id`, keyset on `id` as `id > after` (NOT cursor+skip, see HYR-12 gotcha). Only ids and account ids leave the db.
- Usecase `execute(now)`: pages of 50, max 200 per run, calls `ConnectService.syncReadiness(accountId)` per athlete, one failure logged `connect_readiness_sweep_failed` (warn) and skipped, totals logged `connect_readiness_sweep scanned=n synced=n failed=n` only when non-zero.
- Wire into the existing hourly task: extend `src/auctions/payment-reconciliation.task.ts` only if it already owns hourly work; otherwise a sibling `connect-readiness.task.ts` in `src/connect/` with its own enable flag reusing `PAYMENT_RECONCILIATION_ENABLED`? Decision: reuse `PAYMENT_RECONCILIATION_ENABLED` (no new env), builder confirms the task shape and records the choice in the PR body.
- Tests: usecase spec (`when Stripe says READY` flips stored flags via syncReadiness; `when one athlete fails` continues; `when nothing is stale` is silent; page cap), db int spec with real rows (stale, fresh, no account, READY-fresh, `PROOF_APPROVED` waiting).

Note: `syncReadiness` already guards stale writes with `stripe_connect_synced_at`, so a sweep racing a webhook is safe.

Commit: `feat(connect): reconcile athlete payout readiness with stripe hourly`.

## Slice S5 - hold fallback log code (F5, D6)

Files: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts` (log line where the usecase releases an unusable hold and charges fresh), its spec. Add one `log` level line `settlement_hold_fallback_charge auction=<id> bid=<id> reason=hold_expired|hold_unavailable|no_hold` with no card data. No behavior change.
Tests: assert the logger call per reason (`when the hold expired`, `when the card refused the capture`, `when the winning bid has no hold row`).
Commit: `feat(settlement): log a coded line when a close charge replaces the hold`.

## Slice S6 - sandbox smoke script (F6, D7, D8)

Files:
- Create `scripts/stripe-smoke.ts` (new folder; add to `tsconfig.typecheck.json` include and `eslint`/`.prettierignore` decisions to follow the repo; builder checks `package.json` `files`/`build` so `scripts/` is not shipped). `package.json` script `"stripe:smoke": "tsx scripts/stripe-smoke.ts"` only if `tsx` is already a devDependency; otherwise run via the built `dist` output, do not add a dependency without asking (exact-pin rule).
- It refuses to run unless `STRIPE_MODE=test` and the key is `sk_test_`/`rk_test_`. It constructs `StripeAdapter` directly with a stub `ConfigService` and runs numbered checks, each printing `PASS`, `FAIL` or `SKIP` with the claim text:
  1. Express account creation accepted at the pinned API version (HYR-56), and the account's payout schedule reads back `daily`.
  2. A just-created manual-capture PaymentIntent (test card `pm_card_visa`) appears in `listIntents` immediately (HYR-71) and `captureBefore`-equivalent fields are present on the authorized hold.
  3. `cancelHold` on an already canceled intent is idempotent.
  4. `retrieveIntent` on a charge with a dispute created by test card `4000000000000259` reports `dispute: 'open'`; after `evidence` is not submitted, document the status; won-dispute status is checked with `4000000000001976`-style cards only if Stripe test docs confirm the flow (**[unverified]**, mark `SKIP` with a note otherwise).
  5. `authentication_required` PaymentIntent from `4000002500003155` off-session: record whether the intent is reusable (`requires_action`) for HYR-70 (the spike).
  6. Webhook signature: `constructWebhookEvent` rejects a tampered body.
  Every created object carries metadata `smoke=hyr-24` and is canceled or deleted at the end.
- Tests: unit spec for the guard (refuses live key) and for the result formatter; the Stripe calls themselves are not unit tested.
- The operator records results in the checklist (S7 links them).
Commit: `chore(stripe): add sandbox smoke script for unverified stripe assumptions`.

## Slice S7 - docs

Files: `docs/runbooks/stripe-connect-setup.md`, `docs/runbooks/payment-job-alerts.md`, `README.md`, `docs/runbooks/stripe-launch-checklist.md` (tick items that code slices closed).
- Setup runbook: `STRIPE_MODE` (sixth required var), dispute events to subscribe on the platform endpoint (after S2 deploy), restricted key permission table derived from `StripeGateway` methods (write: Customers, SetupIntents, PaymentIntents, Accounts, Account Links, Transfers, Refunds; read: Charges, Disputes, Events), `stripe listen` caveat resolved or restated per S6 results.
- Alerts runbook: rows for `stripe_dispute_opened`, `stripe_dispute_closed`, `stripe_dispute_unmatched`, `payout_blocked_charge_refunded`, `payout_blocked_charge_disputed`, `connect_readiness_sweep_failed`, `settlement_hold_fallback_charge`, `stripe_event_mode_mismatch`, `stripe_event_api_version_mismatch`, plus alert rules; a "chargeback" procedure: respond in the dashboard within the evidence deadline using proof photo, bid record and ToS acceptance as evidence, who decides, and the manual Transfer reversal procedure for a lost dispute after payout (F9 stays a follow-up).
- README payout paragraph: one sentence on the charge-state gate.
Commit: `docs(stripe): update runbooks for production review changes`.

## Self-review

- Spec coverage: F1 S1, F2 S2, F3 S3, F4 S4, F5 S5, F6 S6, F7 S7, F8/F9/F10 follow-up tickets (spec section 8).
- Risks: S3 relies on an unverified Stripe expansion path and dispute status map, which is why the fail-closed rule exists and S6 checks it; S1 adds a required env var, call it out in the PR for deploy order; S2 requires subscribing the dispute events after deploy (webhook events are not replayed, same as HYR-60/73).
- Placeholder scan: none. Open questions are in the spec, section 5.
