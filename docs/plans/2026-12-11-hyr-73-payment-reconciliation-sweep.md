# HYR-73 Payment Reconciliation Sweep and Webhooks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hourly sweep that cancels leftover and orphaned bid holds, `payment_intent.succeeded|canceled|payment_failed` webhooks, and `error` logs for stray and duplicate charges. No automatic refunds.

**Architecture:** One pure decision function plus one reconciler (`IntentReconciler`) shared by the sweep usecase and a platform webhook handler. Reads Stripe through the gateway (`listIntents`, `retrieveIntent`) and the ledger through a narrow usecase db. Writes only `cancelHold`, `releaseHold` and `VOIDED` rows.

**Tech Stack:** NestJS 12 (ESM), Prisma 6, `stripe` 23.1.0, `@nestjs/schedule`, Vitest 5, `vitest-mock-extended`.

**Spec:** `docs/specs/2026-12-11-hyr-73-payment-reconciliation-sweep-design.md` (deltas and decisions). Parent design: `docs/specs/2026-12-07-hyr-71-payment-reconciliation-design.md` (D1 to D8, 4.1 to 4.4).

**Code source of truth:** this plan reuses `docs/plans/2026-12-07-hyr-71-payment-reconciliation.md` Tasks 4 to 9 (the "HYR-71 plan"). Those tasks hold the reviewed test and implementation code. Each task below says "Follow HYR-71 plan Task N" and then lists every correction against the real code. Apply the corrections; do not improvise others. Both documents live on `hyr-71`, so the stack base must contain them (see Prerequisite).

## Prerequisite (blocks everything)

`hyr-71` (commit `26dedae`, `IntentSnapshot`, `findCloseCharges`, `processing` outcome) is not on `main`. Create `hyr-73` from `hyr-71`, not `main`. Confirm before starting:

Run: `git merge-base --is-ancestor 26dedae HEAD && echo ok`
Expected: `ok`. If not, stop and ask the coordinator (spec question Q1).

Rename the working branch (`west-monroe/hyr-73-ticket`) to `hyr-73` before any push; stacked slices are `hyr-73-a`, `-b`, `-c`, `-d`.

## Proposed ticket split

Estimated about 1,780 changed lines including tests (docs excluded). Over the ~800 cap, so four stacked slices. Backend only, one actor (system jobs on bidder payments), one layer, no schema change, no migration.

| Slice | Branch | Content | Tasks here (HYR-71 plan Tasks reused) | Est. lines | Depends on |
|---|---|---|---|---|---|
| docs | `hyr-73` | this plan + spec | - | docs only | `hyr-71` |
| A intent reads | `hyr-73-a` | `IntentSnapshot.origin`, `listIntents`, `retrieveIntent`, reconcile db | 1 (new), 2 (HYR-71 T4), 3 (T5) | ~560 | docs |
| B decision | `hyr-73-b` | pure decision function, `IntentReconciler`, `recordLapsedHold` | 4 (T6), 5 (T7) | ~550 | A |
| C sweep | `hyr-73-c` | sweep usecase, module, cron task, env flag, service delegates, README | 6 (T8) | ~420 | B |
| D webhooks | `hyr-73-d` | `PaymentIntentHandler`, runbook, README events table | 7 (T9) | ~250 | C |

All slices are sequential (each consumes the previous slice's types). Nothing frontend. No parallel dispatch of builders: one `backend-builder`, one slice at a time; `qa-verifier` and `code-reviewer` per slice.

Follow-ups, own tickets, not in HYR-73: HYR-25 alerts on `payment_reconciliation_*` codes and on a missing hourly heartbeat; finish HYR-70 wiring (`markActionRequired`); staff runbook or view for refunding flagged charges; transfer and refund reconciliation.

## Global Constraints

- Only `*.db.ts` imports Prisma; only `src/stripe/stripe.adapter.ts` imports `stripe` (`npm run lint:arch`).
- Explicit return types everywhere. No single-letter names. No inline `if`. Blank line before `if`/`for`/`return`/`throw` unless first in block. `readonly` constructor properties. Numeric separators on 5+ digit literals.
- No barrel files. No comments unless the why is non-obvious. No new dependencies.
- Branded types for ids and `Cents`, branded in the adapter and `*.db.ts` only.
- Error messages and log codes are snake_case. Pure helpers throw codes and never log.
- Tests: nested `describe('when ...')` per condition, short `it` titles.
- Sweep and webhooks never charge, capture, refund, change an auction outcome or bid status, or write `CAPTURED`, `REFUNDED` or `FAILED`.
- Conventional commits, ending with the attribution line from the session. Stage and stop for the user's `/crit` review before each commit. Linear: HYR-73 to In Progress before starting, In Review when slice D is staged.
- Verify each slice with `npm run verify`; for db specs `docker compose up -d` then `npm run test:integration` (Postgres 5435).

---

## Slice A: intent reads (`hyr-73-a`)

### Task 1: `IntentSnapshot.origin`

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`, `src/stripe/stripe.adapter.ts`
- Modify (fixture churn): `src/stripe/stripe.adapter.spec.ts`, `src/auctions/usecases/settle-auctions/earlier-charge.spec.ts`, `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Produces: `IntentOrigin`; `IntentSnapshot.origin: IntentOrigin`.

- [ ] **Step 1: Failing adapter tests**

In the existing `findCloseCharges` tests, expect `origin: { kind: 'close_charge', auctionId: 'auction-1', bidId: 'bid-1', bidderId: 'bidder-1' }` on the returned snapshot (and keep `disputed`). Add a `describe('intent origin')` driven through `findCloseCharges` and, after Task 2, `listIntents`, with one case per row:

| Raw intent | Expected `origin` |
|---|---|
| `metadata.purpose = auction_close_charge` with `auctionId`, `bidId`, `bidderId` | `close_charge` with those ids |
| `capture_method: manual`, metadata `auctionId`, `bidderId`, `attemptId` | `bid_hold` with `auctionId`, `bidderId` |
| manual capture, metadata missing `attemptId` | `unknown` |
| automatic capture, metadata has `attemptId` but no `purpose` | `unknown` |
| `purpose` set, `bidId` empty string | `unknown` (branding throws, caught) |
| `metadata` `{}` | `unknown` |

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts` - FAIL.

- [ ] **Step 2: Add the port type**

In `stripe-gateway.ts` add `IntentOrigin` exactly as in HYR-71 spec 4.1 and `origin: IntentOrigin;` to `IntentSnapshot`. Import `AuctionId`, `BidderId` types if not already imported.

- [ ] **Step 3: Implement**

Follow HYR-71 plan Task 2 Step 4 for `intentOrigin` (module-level pure function above the class, `try`/`catch` around the id constructors, no logging). Then change the existing `toIntentSnapshot` on `hyr-71` to add one line:

```ts
      origin: intentOrigin(intent),
```

Imports: `auctionId`, `bidderId`, `bidId` as values from `../common/ids`; keep the `AuctionId`/`BidId` type imports already there. Do not touch `disputed`.

- [ ] **Step 4: Fix fixtures**

Every `IntentSnapshot` literal and helper in the three spec files gets `origin: { kind: 'unknown' }` unless the test is about close charges. Run `npm run typecheck` and fix each reported site. No assertion in the settle specs should change meaning.

- [ ] **Step 5: Verify**

Run: `npx vitest run src/stripe src/auctions/usecases/settle-auctions` and `npm run typecheck`. Expected PASS.

### Task 2: `listIntents` and `retrieveIntent`

Follow HYR-71 plan Task 4. Corrections:

1. `toIntentSnapshot` already exists and now includes `disputed` and `origin`. Expected snapshots in the new tests must include `disputed`. With `latest_charge: null` it is `false`. With an expanded charge object it is `true` unless the fixture sets `disputed: false`, so every `latest_charge` fixture (including the `retrieveIntent` test's `{ amount_refunded: 5_000 }`) needs `disputed: false` unless the case is about a dispute. Add one case: expanded charge with `disputed: true` gives `disputed: true`.
2. `INTENT_PAGE_SIZE`, `INTENT_STATUSES` and `MILLIS_PER_SECOND` already exist; add only `toEpochSeconds` (a module function, `Math.floor(date.getTime() / MILLIS_PER_SECOND)`). An inverse conversion at line 91 already exists; do not reuse it.
3. The date maths in the plan's test is correct: `2026-11-01T00:00:00Z` is `1_793_491_200` and `2026-11-09T00:00:00Z` is `1_794_182_400`.
4. Tests use the existing `mocks.paymentIntentsList` and `mocks.paymentIntentsRetrieve` from HYR-71; check they exist and add `paymentIntentsRetrieve` only if missing.
5. `listIntents` types `params` as `Stripe.PaymentIntentListParams` like `findCloseCharges` does, to avoid the implicit-any on the spread.

- [ ] Run: `npx vitest run src/stripe/stripe.adapter.spec.ts` - PASS.

### Task 3: Reconcile db

Follow HYR-71 plan Task 5. Corrections:

1. Use the Prisma enum types actually exported by the generated client for bid status, auction outcome and escrow type (`BidStatus`, `AuctionOutcome`, `EscrowTransactionType`); confirm the names with `grep -n "^enum" prisma/schema.prisma` before writing the db file.
2. Add one int case: an intent whose rows are `AUTHORIZED`, `CAPTURED`, `REFUNDED` returns all three types (REFUNDED rows exist since HYR-15 and HYR-19, the decision must see them).
3. `originExists` must return `false` when only one of auction and bidder exists (two unit cases).
4. Interim note for the PR description: this usecase db is a new narrow class, not a view over an existing db, so the "dedicated interface backed by the same class" shortcut is not used.

- [ ] **Manual gate (test mode, record result in the slice A PR description):** create a PaymentIntent for a test customer and immediately run `stripe payment_intents list --customer <cus>`. Expected: it is listed. This protects HYR-71's `findCloseCharges`. If it is not listed, stop and tell the coordinator; settlement's lookup assumption is wrong and HYR-71 needs a follow-up before HYR-73 ships.
- [ ] **Verify, stage, stop:** `npm run verify && npm run test:integration`.

```bash
git add src/stripe src/auctions/usecases/reconcile-payments src/auctions/usecases/settle-auctions
# after approval: git commit -m "feat(stripe): add payment intent origin, listing and reconciliation reads"
```

---

## Slice B: decision (`hyr-73-b`)

### Task 4: Pure decision function

Follow HYR-71 plan Task 6 (spec and implementation). Corrections:

1. Test helper `intent()` builds the snapshot with `disputed: false` and an `origin`; the plan's helper predates both fields.
2. Add cases: a `canceled` intent whose ledger types are `AUTHORIZED`, `CAPTURED`, `REFUNDED` gives `none` (not an open hold); a `succeeded` hold intent whose ledger has `CAPTURED` on this intent and `REFUNDED` gives `none`; an intent with status `requires_action` gives `none`.
3. `describe.each` rows use `as const` tuples; keep the repo's lint rule on `_label`-style unused parameters satisfied (rename to `_title` only if lint complains).

- [ ] Run: `npx vitest run src/auctions/usecases/reconcile-payments/decide-reconciliation.spec.ts` - PASS.

### Task 5: Reconciler and `recordLapsedHold`

Follow HYR-71 plan Task 7. Corrections:

1. Provide the reconciler spec in full (the plan only lists cases). Use `mockDeep` for `ReconcilePaymentsUsecaseDb`, `StripeGateway`, `EscrowTransactionService`; spy `Logger.prototype.warn`/`error`/`log`. One `describe` per case in the plan's bullet list plus: `when the cancel of an orphan fails` (the rejection propagates, nothing is logged as canceled), and `when the intent has no decidable status` (no db call).
2. `IntentReconciler` is a plain provider; register it in the sweep module in Task 6, not in `AuctionsModule`.
3. `describeOrigin` is only for log text; keep it free of any id that is not already branded.
4. Add `recordLapsedHold` to `EscrowTransactionService` and its spec as in the plan. `EscrowModule` already exports the service.

- [ ] **Verify, stage, stop:** `npm run verify`.

```bash
git add src/auctions/usecases/reconcile-payments src/escrow
# after approval: git commit -m "feat(auctions): decide and apply payment intent reconciliation"
```

---

## Slice C: sweep (`hyr-73-c`)

### Task 6: Sweep usecase, module, task, env flag, delegates

Follow HYR-71 plan Task 8. Corrections:

1. `AuctionService` already takes eight usecases; add `ReconcilePaymentsUsecase` as one more `private readonly` constructor parameter and add the mock to `auction.service.spec.ts` providers.
2. `AuctionsModule` imports `ReconcilePaymentsModule` (no `StripeModule` needed here in this slice) and lists `PaymentReconciliationTask` in `providers`. Confirm `ScheduleModule.forRoot()` is already registered by running `grep -rn "ScheduleModule" src`; the scheduler task relies on it.
3. Env flag: the existing `AUCTION_SCHEDULER_ENABLED` transform is inline. Extract it to the module-level `toBoolean` function from the plan and use it for both flags; keep the spec's existing assertions green and add the three new ones (default `true`, `'false'` gives `false`, `'yes'` rejected).
4. Task spec: add the case `when the flag is read` using `ConfigService` mocked with `mockDeep`, matching how `auction-scheduler.task.spec.ts` builds its config.
5. README: replace the sentence at README line 207 ("Until the reconciliation sweep ticket lands, Stripe drops such holds at `capture_before` (about 7 days).") with "The hourly reconciliation sweep cancels them." Add the "Payment reconciliation" paragraph: cadence `17 * * * *`, window 8 days to 15 minutes, automatic actions (spec D1), log codes (spec D8), the `PAYMENT_RECONCILIATION_ENABLED` flag, and the first-run note from spec R5.
6. `.env.example`: `PAYMENT_RECONCILIATION_ENABLED=true`.
7. Totals typing: `totals[result] += 1` after the `result !== 'none'` guard type-checks only if `ReconciliationResult` minus `'none'` equals the `ReconcileTotals` keys (`canceled`, `released`, `voided`, `flagged`). Keep those names identical.

- [ ] **Manual check (test mode, record in PR):** create a manual-capture intent with `auctionId`, `bidderId`, `attemptId` of local rows and no escrow row; wait 15 minutes; trigger a run; expect it canceled. Run once with a hold whose ids do not exist locally; expect `payment_reconciliation_unknown_hold` and the hold untouched.
- [ ] **Verify, stage, stop:** `npm run verify && npm run test:integration`.

```bash
git add src/auctions src/config .env.example README.md
# after approval: git commit -m "feat(auctions): add hourly payment reconciliation sweep"
```

---

## Slice D: webhooks (`hyr-73-d`)

### Task 7: `payment_intent.*` handler

Follow HYR-71 plan Task 9. Corrections:

1. Model the handler on `src/bidders/setup-intent-succeeded.handler.ts` (same registry, same connected-account guard).
2. The plan's `parseId` branch for a non-string `data.id` builds `stripePaymentIntentId('')`, which throws `InvalidValueError`; catch only that error type (rethrow anything else), as the setup-intent handler does.
3. `AuctionsModule` imports `StripeModule` for the registry; check there is no import cycle (`StripeModule` does not import `AuctionsModule`).
4. Runbook: platform row events become `setup_intent.succeeded`, `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`, and the sentence in section 4 about PaymentIntent events "coming with HYR-11/14" is replaced. Add the checklist line in section 9. Also note in section 3 or 4 that a restricted key needs read on PaymentIntents and Charges.
5. README "Stripe events handled" table: add the three rows (the table currently lists only `account.updated`; add `setup_intent.succeeded` too only if it takes one line, otherwise leave it).
6. Add one webhook-flow test in the existing `src/stripe/webhooks/stripe-webhook.int.spec.ts` style only if it can reuse that spec's harness without new fixtures; otherwise skip and rely on the handler unit spec.

- [ ] **Manual check (test mode):** `stripe listen --forward-to localhost:3000/stripe/webhooks/platform`; cancel a leading bid's hold in the dashboard; expect a `VOIDED` row and that the bid and auction are unchanged.
- [ ] **Verify, stage, stop:** `npm run verify && npm run test:integration`.

```bash
git add src/auctions docs/runbooks README.md
# after approval: git commit -m "feat(stripe): handle payment_intent webhooks for reconciliation"
```

---

## Deploy and rollback

1. Slices A to C: sweep runs on deploy (default `true`). Read the first run's totals and flagged codes before letting it run unattended in live. Set `PAYMENT_RECONCILIATION_ENABLED=false` to stop it.
2. Slice D: deploy first, then subscribe the three events on the platform endpoint (test, then live). Unsubscribing is the webhook rollback.
3. No schema change, so no data rollback.
