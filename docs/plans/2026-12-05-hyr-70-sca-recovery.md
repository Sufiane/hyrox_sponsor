# HYR-70 SCA Recovery at Close Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** When a fresh off-session charge at close needs 3-D Secure, email the bidder a link, let them confirm on-session within 24 h, and only then fall back to the HYR-69 fail path.

**Architecture:** Settle moves such an auction to a new outcome `PAYMENT_ACTION_REQUIRED` (winner stays `WON`, failed PI stored on the auction). A resolver in the lifecycle tick reads the PI from Stripe each tick: `succeeded` -> paid; deadline passed -> cancel PI, `FAILED` row, HYR-69 `RunnerUpFallback`. A public endpoint hands the web page the PI client secret behind a signed link token.

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16), `vitest-mock-extended`, SvelteKit, `@stripe/stripe-js`.

**Spec:** `docs/specs/2026-12-05-hyr-70-sca-recovery-design.md` (decisions D1-D13, open questions section 9; this plan assumes every "recommended" answer. If the user changes one, stop and re-plan the affected slice).

## Prerequisite

`hyr-70` is at the HYR-68 tip. Rebase onto `hyr-69` (`723123c`) first. File names below are the HYR-69 shapes (`runner-up-fallback.ts`, `notify(auctionId, bidId, outcome)`, `handOver`, `BidStatus.PAYMENT_FAILED`).

## Proposed ticket split (stacked / parallel PRs)

| Slice | Layer / actor | Content | Est. lines (with tests) | Depends on |
|---|---|---|---|---|
| A | backend, stripe | SCA outcome, `retrieveRecoveryIntent`, spike | ~300 | none |
| B | schema + backend, settlement | enum, columns, `markActionRequired`, widened CAS | ~400 | none |
| D | backend, system job | resolver + tick wiring | ~600 | A, B |
| E | backend, public (guest bidder) | token service + session endpoint | ~600 | A, B |
| F | web, public (guest bidder) | `/pay/[token]` page | ~350 | E contract |
| C | backend, settlement | switch-on: transition, link email, env | ~400 | A, B, E |
| G (separate ticket, optional) | schema + backend | `escrow_transactions.failure_code` | ~100 | none |

Total about 2_650 without G (2_750 with it). One PR would break the 800 cap and mix layers, so six slices. Order: A and B in parallel; D and E in parallel; F after E (starts against a fake api); C last. Slices A, B, D, E, F ship dormant: no auction enters the new state until C merges. Backend (D, E) and web (F) are independent after E's contract is fixed.

## Global Constraints

- Repo style: explicit return types on every function/method; no single-letter variables (loop counters `i`/`j`/`k` only); braces and body on its own line for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; constructor params `private readonly`; no comments unless a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: `*.service.ts`, `*.usecase.ts`, `settlement-notifier.ts`, `runner-up-fallback.ts` MUST NOT import Prisma. Only `*.db.ts` do (`npm run lint:arch`). Stripe only in `stripe.adapter.ts`.
- Branded types: ids via `src/common/ids`, `Cents`, `NormalizedEmail`, Stripe ids via `src/common/stripe-ids`. Brand at db/adapter boundary only.
- Errors: snake_case codes (`recovery_token_invalid`, `recovery_closed`, `payment_not_confirmable`); readable detail goes to the class `Logger` with ids only. Never log the token, client secret or email.
- Tests: Vitest, nested `describe('when ...')` per condition, short `it` titles, shared setup in that `describe`'s `beforeEach`.
- Constants in code: `PAYMENT_ACTION_WINDOW_HOURS = 24`. Env: `PAYMENT_RECOVERY_BASE_URL` (required URL).
- Dependencies: no new npm dependency.
- Commits: Conventional Commits, end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop for `/crit` before committing. Branch `hyr-70`; never rename after the PR exists.
- Gate per slice: `npm run verify:fast` green; `npm run test:integration` when Postgres (port 5435) is reachable.

---

## Slice A: gateway SCA outcome and recovery intent

### Task 1: Stripe spike (no code kept)

**Files:** none (findings go into the PR description and, if they contradict spec D3, into `docs/specs/2026-12-05-hyr-70-sca-recovery-design.md`).

- [ ] **Step 1:** In Stripe test mode create a customer, attach `pm_card_authenticationRequired`, create a PI with `confirm: true, off_session: true, amount: 5000, currency: 'usd'`. Record the error `code`, `decline_code`, `error.payment_intent.status`, whether `payment_method` is set, whether `client_secret` is present.
- [ ] **Step 2:** Retrieve the PI with the secret key; confirm `client_secret` is readable.
- [ ] **Step 3:** Confirm it in a browser with `confirmCardPayment(clientSecret, { payment_method })` and the 3DS test challenge. Record the final status.
- [ ] **Step 4:** Decision: reusable -> continue; not reusable -> switch spec D2 to option (b) and re-plan Tasks 2 and 6 (create a new on-session PI in the session usecase).

### Task 2: `authentication_required` as a charge outcome

**Files:**
- Modify: `src/stripe/stripe-gateway.ts` (`CardCharge`)
- Modify: `src/stripe/stripe.adapter.ts` (`chargeRefusal`, `chargeSavedCard` status branch)
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Produces: `CardCharge` gains `{ outcome: 'authentication_required'; paymentIntentId: StripePaymentIntentId }`.

- [ ] **Step 1: Failing tests** in `describe('chargeSavedCard')`: `when Stripe answers authentication_required` (card error, `code` set, `payment_intent.id` set) -> returns the new outcome and does not cancel; `when only decline_code is authentication_required` same; `when the call returns status requires_action` -> new outcome, `paymentIntents.cancel` not called; `when authentication_required carries no payment intent id` -> `declined` with reason `authentication_required`.
- [ ] **Step 2:** Run `npx vitest run src/stripe/stripe.adapter.spec.ts`. Expected FAIL.
- [ ] **Step 3: Implement.** In `chargeRefusal`:

```ts
const intentId = this.failedIntentId(error);

if (reason === AUTHENTICATION_REQUIRED && intentId !== null) {
  this.logger.warn(`Stripe close charge ${intentId} needs authentication`);

  return { outcome: 'authentication_required', paymentIntentId: intentId };
}
```

and before the cancel in the non-`succeeded` branch: `if (intent.status === 'requires_action') { return { outcome: 'authentication_required', paymentIntentId }; }`. Add `const AUTHENTICATION_REQUIRED = 'authentication_required'`.
- [ ] **Step 4:** Run the spec. Expected PASS.
- [ ] **Step 5: Stage** `feat(stripe): report authentication_required as its own charge outcome`.

### Task 3: `retrieveRecoveryIntent`

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`, `src/stripe/stripe.adapter.ts`
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Produces:

```ts
export type RecoveryIntentStatus = 'succeeded' | 'processing' | 'confirmable' | 'canceled';

export type RecoveryIntent = {
  id: StripePaymentIntentId;
  status: RecoveryIntentStatus;
  clientSecret: string;
  paymentMethodId: StripePaymentMethodId | null;
};

abstract retrieveRecoveryIntent(paymentIntentId: StripePaymentIntentId): Promise<RecoveryIntent>;
```

Mapping: `succeeded` -> `succeeded`; `processing` -> `processing`; `canceled` -> `canceled`; `requires_payment_method` | `requires_action` | `requires_confirmation` -> `confirmable`; `requires_capture` or anything else -> `StripeUnavailableError` with an `error` log.

- [ ] **Step 1: Failing tests** `describe('retrieveRecoveryIntent')`: call args; each status mapping; expanded `payment_method` object vs string vs null; null `client_secret` -> `StripeUnavailableError`; malformed id -> `StripeUnavailableError`; secret never in logs.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3: Implement** `this.call('retrieveRecoveryIntent', () => this.client.paymentIntents.retrieve(id))`, brand through `brandReturnedId`.
- [ ] **Step 4:** Run, expect PASS. Add the method to any fake gateway used by integration specs (`src/testing`).
- [ ] **Step 5: Stage** `feat(stripe): retrieve a payment intent for recovery`.

---

## Slice B: schema and settle db

### Task 4: schema and migration

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261205090000_payment_action_required/migration.sql`

- [ ] **Step 1:** Add `PAYMENT_ACTION_REQUIRED` to `AuctionOutcome`; add to `Auction`: `paymentActionDeadlineAt DateTime? @map("payment_action_deadline_at") @db.Timestamptz(3)` and `paymentActionIntentId String? @map("payment_action_intent_id")`.
- [ ] **Step 2:** Migration: `ALTER TYPE "auction_outcome" ADD VALUE 'PAYMENT_ACTION_REQUIRED';` then `ALTER TABLE "auctions" ADD COLUMN "payment_action_deadline_at" TIMESTAMPTZ(3), ADD COLUMN "payment_action_intent_id" TEXT;`. No index (few rows; resolver filters on `status = CLOSED AND outcome`, same as settle).
- [ ] **Step 3:** `npx prisma validate && npx prisma generate`; apply on the throwaway Postgres.
- [ ] **Step 4: Stage** `feat(auctions): add payment action required outcome and columns`.

### Task 5: settle db writes

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts`
- Test: `settle-auctions.usecase.db.spec.ts`, `settle-auctions.usecase.db.int.spec.ts`

**Interfaces:**
- Produces:

```ts
export type ActionRequiredSettlement = {
  auctionId: AuctionId;
  paymentIntentId: StripePaymentIntentId;
  deadlineAt: Date;
};

markActionRequired(input: ActionRequiredSettlement): Promise<boolean>;
```

- Changes: `markPaid`, `markPaymentFailed`, `handOver` CAS predicate becomes `outcome: { in: ['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED'] }` and each also sets `paymentActionDeadlineAt: null, paymentActionIntentId: null`.

- [ ] **Step 1: Failing unit tests:** `markActionRequired` issues one `updateMany` with `where { id, status CLOSED, outcome PAYMENT_PENDING }`, `data { outcome PAYMENT_ACTION_REQUIRED, paymentActionDeadlineAt, paymentActionIntentId, settlementClaimedAt null }`, returns `count === 1`; the three widened writes assert the `in` predicate and the cleared columns.
- [ ] **Step 2:** Run spec, expect FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Failing integration tests:** `markActionRequired` twice -> true then false; `markPaid` from `PAYMENT_ACTION_REQUIRED` -> `AWAITING_PROOF`, one `CAPTURED` row, columns null; `markPaymentFailed` from the waiting state writes `FAILED`, bid `PAYMENT_FAILED`; `handOver` from the waiting state returns `handed_over`, auction `PAYMENT_PENDING`, columns null; the HYR-69 single-`WON` index still holds.
- [ ] **Step 5:** Run `npm run test:integration -- settle-auctions.usecase.db`, expect PASS.
- [ ] **Step 6: Stage** `feat(auctions): persist the waiting-for-bidder settlement state`.

---

## Slice D: resolver (dormant until C)

### Task 6: narrow the fallback input

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/runner-up-fallback.ts`, `settle-auctions.module.ts` (export `RunnerUpFallback`, `SettlementNotifier`)
- Test: `runner-up-fallback.spec.ts`

- [ ] **Step 1:** Test that `fallBackFrom` accepts `settlement: Pick<Settlement, 'auctionId' | 'raceDate'>` (type-level via a call in the spec).
- [ ] **Step 2:** Change `FallbackInput.settlement` to the `Pick`; export providers from `SettleAuctionsModule`.
- [ ] **Step 3:** `npx vitest run src/auctions/usecases/settle-auctions`; PASS.
- [ ] **Step 4: Stage** `refactor(auctions): narrow runner-up fallback input`.

### Task 7: resolver db

**Files:**
- Create: `src/auctions/usecases/resolve-payment-actions/resolve-payment-actions.usecase.db.ts`, `.db.spec.ts`, `.db.int.spec.ts`

**Interfaces:**
- Produces:

```ts
export type AwaitingPayment = {
  auctionId: AuctionId;
  raceDate: Date;
  deadlineAt: Date;
  paymentIntentId: StripePaymentIntentId;
  bid: { bidId: BidId; bidderId: BidderId; amountCents: Cents };
};

findAwaiting(after: AuctionId | null, limit: number): Promise<AuctionId[]>;
loadAwaiting(auctionId: AuctionId): Promise<AwaitingPayment | null>;
```

`loadAwaiting` returns null unless the auction is `CLOSED`, outcome `PAYMENT_ACTION_REQUIRED`, both columns set and exactly one `WON` bid exists.

- [ ] **Step 1: Failing unit tests** for query shapes (where, order by id, cursor, `take`) and branding.
- [ ] **Step 2: Failing int tests:** selection ignores other outcomes; null when the `WON` bid is missing; paging.
- [ ] **Step 3: Implement**, run unit and int, PASS.
- [ ] **Step 4: Stage** `feat(auctions): load auctions waiting for bidder payment action`.

### Task 8: resolver usecase

**Files:**
- Create: `resolve-payment-actions.usecase.ts`, `.usecase.spec.ts`, `resolve-payment-actions.module.ts`
- Consumes: `StripeGateway.retrieveRecoveryIntent`, `cancelHold`; `SettleAuctionsUsecaseDb.markPaid`; `RunnerUpFallback.fallBackFrom`; `SettlementNotifier.notify`; `proofDeadline`; `processInBatches`.

**Interfaces:**
- Produces: `ResolveTotals = { recovered: number; expired: number; handedOver: number; deferred: number }`; `execute(now: Date): Promise<ResolveTotals>`.

- [ ] **Step 1: Failing tests** (mocked collaborators), one `describe` each: `when the intent succeeded` (markPaid with `proofDeadline(raceDate)`, notify `paid`, `recovered + 1`); `when markPaid lost the CAS` (error log, no notify); `when the intent is processing` (nothing, even past deadline); `when the intent is confirmable and before the deadline` (nothing); `when confirmable and past the deadline` (cancel then `fallBackFrom` with `failedCharge { bidId, paymentIntentId, amountCents }`; result maps `handed_over -> handedOver`, `exhausted -> expired`, `lost_race` -> nothing, `deferred -> deferred`); `when cancel throws and a second retrieve says succeeded` (paid); `when the intent is canceled` (treated as expired, no cancel call); `when Stripe throws` (deferred, no writes); `when loadAwaiting returns null` (skip); paging.
- [ ] **Step 2:** Run, expect FAIL.
- [ ] **Step 3: Implement** `settleOne` with try/catch per auction (error log, `deferred + 1`), mirror `SettleAuctionsUsecase` structure.
- [ ] **Step 4:** Run, PASS.
- [ ] **Step 5: Stage** `feat(auctions): resolve payment actions in the lifecycle tick`.

### Task 9: tick wiring and counters

**Files:**
- Modify: `src/auctions/auction.service.ts`, `auction.service.spec.ts`, `auction-scheduler.task.ts`, `auction-scheduler.task.spec.ts`, `auctions.module.ts`

- [ ] **Step 1: Failing tests:** `runLifecycleTick` runs resolve concurrently with the other branches, guarded (failure -> zero totals, `error` log); result gains `recovered`, `actionExpired`, `recoveryDeferred`; task log line prints them when non-zero.
- [ ] **Step 2:** Implement `Promise.all([materializeThenOpen, closeThenSettle, resolvePaymentActions])`.
- [ ] **Step 3:** Run `npx vitest run src/auctions`; PASS.
- [ ] **Step 4: Stage** `feat(auctions): run the payment action resolver every tick`.

### Task 10: resolver integration spec

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts` (or new `payment-action.int.spec.ts` beside it)

- [ ] **Step 1:** Seed an auction already in `PAYMENT_ACTION_REQUIRED` with a fake gateway. Cases: intent succeeded -> `AWAITING_PROOF`, `CAPTURED` row, paid emails sent; past deadline with a consenting runner-up -> failed bid `PAYMENT_FAILED`, `FAILED` row, runner-up `WON`, auction `PAYMENT_PENDING`; past deadline, no runner-up -> `PAYMENT_FAILED`; succeeded exactly at expiry (cancel race) -> paid.
- [ ] **Step 2:** Run `npm run test:integration`; PASS.
- [ ] **Step 3: Stage** `test(auctions): cover payment action resolution against postgres`.

---

## Slice E: recovery token and session endpoint (dormant until C)

### Task 11: recovery token service

**Files:**
- Create: `src/auctions/payment-recovery-token.service.ts`, `.spec.ts`; `src/common/payment-recovery-token.ts` (brand, type-only `.d.ts` per repo pattern plus validating constructor file)
- Modify: `src/auctions/auctions.module.ts` (import `JwtModule` as `BidderTokenModule` does, reuse `BidderTokenConfig` secret)

**Interfaces:**
- Produces:

```ts
export type RecoveryClaims = { auctionId: AuctionId; bidId: BidId };
issue(claims: RecoveryClaims, expiresAt: Date): Promise<PaymentRecoveryToken>;
verify(raw: string): Promise<RecoveryClaims>;   // throws UnauthorizedException('recovery_token_invalid')
```

JWT: HS256, `iss hyrox-api`, `aud hyrox-payment-recovery`, `sub auctionId`, `bid bidId`, `exp` from `expiresAt`.

- [ ] **Step 1: Failing tests:** round trip; bidder-audience token rejected; expired rejected; tampered rejected; missing `bid` claim rejected; log never contains the token.
- [ ] **Step 2-4:** run, implement, run.
- [ ] **Step 5: Stage** `feat(auctions): sign payment recovery tokens`.

### Task 12: session usecase and db

**Files:**
- Create: `src/auctions/usecases/open-payment-recovery/open-payment-recovery.usecase.ts`, `.usecase.db.ts`, `.module.ts`, specs

**Interfaces:**
- Consumes: `PaymentRecoveryTokenService.verify`; `StripeGateway.retrieveRecoveryIntent`.
- Produces:

```ts
type PaymentRecoverySession = {
  amountCents: Cents; zone: string; raceName: string;
  deadlineAt: Date; clientSecret: string; paymentMethodId: StripePaymentMethodId;
};
execute(rawToken: string, now: Date): Promise<PaymentRecoverySession>;
```

Db: `loadForSession(auctionId): Promise<{ outcome; deadlineAt; paymentIntentId; wonBidId; amountCents; zone; raceName; bidderPaymentMethodId } | null>`.

Order: verify token (401) -> load (null or outcome not waiting or `wonBidId !== claims.bidId` or `deadlineAt <= now` -> 410 `recovery_closed`, `warn`) -> retrieve intent (`succeeded|processing|canceled` -> 410 for succeeded/canceled, 409 `payment_not_confirmable` for processing) -> payment method = intent's else bidder's saved card; none -> 409 `payment_not_confirmable`.

- [ ] **Step 1: Failing tests,** one `describe` per branch above plus success shape; assert no Stripe call on 401/410-by-state and that logs never contain token or secret.
- [ ] **Step 2-4:** run, implement, run.
- [ ] **Step 5: Stage** `feat(auctions): open a payment recovery session`.

### Task 13: controller, DTO, service delegate

**Files:**
- Create: `src/auctions/payment-recovery.controller.ts`, `.spec.ts`, `dto/open-payment-recovery.dto.ts`, `payment-recovery-response.ts`, `.spec.ts`
- Modify: `src/auctions/auction.service.ts` (one-line delegate), `auctions.module.ts`, `README.md` (endpoint section)

- [ ] **Step 1: Failing tests:** `POST /payment-recoveries/session` 200 with the exact response shape (`deadlineAt` ISO), `Cache-Control: no-store`; DTO rejects empty and > 1024 chars and unknown fields (400 `validation_failed`); 11th call in a minute -> 429.
- [ ] **Step 2:** Implement `@Controller('payment-recoveries') @Post('session') @HttpCode(200) @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Header('Cache-Control', 'no-store')`.
- [ ] **Step 3:** Run, PASS.
- [ ] **Step 4: Stage** `feat(auctions): expose the payment recovery session endpoint`.

---

## Slice F: web page

### Task 14: api client and Stripe wrapper

**Files:**
- Create: `web/src/lib/payment-recovery/recovery-api.ts`, `.spec.ts`, `recovery-errors.ts`, `.spec.ts`
- Modify: `web/src/lib/bidder/stripe-loader.ts` (+ spec): add `confirmPayment(clientSecret: string, paymentMethodId: string): Promise<PaymentConfirmResult>` to `StripeClient`, wrapping `stripe.confirmCardPayment`. Non-card flows are not supported.

**Interfaces:**
- Produces: `openSession(token: string): Promise<ApiResult<RecoverySessionResponse>>` (POST `${baseUrl}/payment-recoveries/session`, body `{ token }`); messages for `recovery_token_invalid`, `recovery_closed`, `payment_not_confirmable`.

- [ ] **Step 1-4:** failing tests (URL, body, error mapping, `confirmCardPayment` call args and error mapping), implement, run `npm run test --workspace web`, PASS.
- [ ] **Step 5: Stage** `feat(web): add payment recovery api client`.

### Task 15: `/pay/[token]` page and component

**Files:**
- Create: `web/src/lib/payment-recovery/PaymentRecovery.svelte`, `.spec.ts`; `web/src/routes/pay/[token]/+page.svelte`, `+page.ts` (no server load; token from params)
- Modify: none outside web.

States: `loading -> ready (amount, zone label via body-map helper, race, deadline) -> confirming -> submitted`; `failed` (retry only re-confirms the same session, no new fetch); `closed` (410); `invalid` (401); `unavailable` (other). Copy: "Your bank needs you to confirm this payment" / "Payment submitted. You will get a confirmation email shortly." No auto-polling.

- [ ] **Step 1: Failing component tests:** each state renders its message; confirm calls `confirmPayment(clientSecret, paymentMethodId)` once; Stripe error -> `failed` with Stripe's message and a "Try again" button that calls `confirmPayment` again, not `openSession`; 410 -> closed text; token never rendered or logged.
- [ ] **Step 2-4:** implement, run web tests and `npm run check --workspace web`.
- [ ] **Step 5: Stage** `feat(web): add the payment recovery page`.

---

## Slice C: switch-on

### Task 16: env, link and message template

**Files:**
- Modify: `src/config/env.validation.ts` (+ `env.validation.spec.ts`): `PAYMENT_RECOVERY_BASE_URL` required, `@IsUrl({ require_tld: false })`, trailing slash stripped; `.env.example`, `README.md`
- Modify: `src/notifications/notifier.ts` (kind `settlement_action_required_bidder`), `src/notifications/logging-notifier.adapter.ts` (+ spec): redact `/pay/<token>` to `/pay/***` when `NODE_ENV === 'production'`
- Modify: `settlement-messages.ts` (+ spec), `notification-context.ts`, `settlement-notifier.ts` (+ spec)

**Interfaces:**
- `SettlementOutcome` gains `'action_required'`. `settlementMessages('action_required', context)` returns one message to the bidder only; `context.recoveryLink: string | null` is required for this outcome. `SettlementNotifier.notify(auctionId, bidId, 'action_required')` issues the token (`PaymentRecoveryTokenService.issue({ auctionId, bidId }, context.actionDeadlineAt)`) and passes the link. `NotificationContext` gains `actionDeadlineAt: Date | null` (read from `paymentActionDeadlineAt` in `loadNotificationContext`).

- [ ] **Step 1: Failing tests:** env rejects missing/non-URL, strips trailing slash; template has subject "Confirm your payment: {zone} sponsorship at {race}", amount, deadline in race timezone, link, no decline code, no athlete message; notifier issues the token with the deadline and never logs it; logging adapter redacts the token in production and keeps it otherwise.
- [ ] **Step 2-4:** implement, run `npx vitest run src/config src/notifications src/auctions/usecases/settle-auctions`, PASS.
- [ ] **Step 5: Stage** `feat(auctions): email a payment confirmation link`.

### Task 17: settle usecase transition

**Files:**
- Modify: `settle-auctions.usecase.ts`, `settle-auctions.usecase.spec.ts`, `src/auctions/auction.service.ts` + spec (counter), `auction-scheduler.task.ts` + spec
- Modify: `src/auctions/auction-window.ts` (+ spec): `PAYMENT_ACTION_WINDOW_HOURS = 24`, `paymentActionDeadline(now: Date, raceDate: Date): Date` = `min(now + 24h, raceDate)`

**Interfaces:**
- `Collection` gains `{ outcome: 'action_required'; paymentIntentId: StripePaymentIntentId }`; `chargeSavedCard` maps `charge.outcome === 'authentication_required'` to it. `SettlementResult` gains `'action_required'`; `SettleTotals` gains `actionRequired: number`.

- [ ] **Step 1: Failing tests:** `when the charge needs authentication` -> `markActionRequired({ auctionId, paymentIntentId, deadlineAt })` called with the window deadline, notify `action_required`, no fallback, no escrow row, `actionRequired + 1`; `when raceDate <= now` -> no transition, fail path with `failedPaymentIntentId` = that PI (cancel it first via `stripe.cancelHold`); `when markActionRequired lost the CAS` -> `already_settled`, `warn`, no notification; `when it throws` -> deferred; window helper cases (24 h, capped at race date).
- [ ] **Step 2-4:** implement and run `npx vitest run src/auctions`.
- [ ] **Step 5:** Extend the close-then-settle integration spec: close with an expired hold and a fake gateway answering `authentication_required` -> auction `PAYMENT_ACTION_REQUIRED`, bid `WON`, columns set, one `settlement_action_required_bidder` message; then the Task 10 resolver cases chain on it.
- [ ] **Step 6:** Run `npm run verify:fast` and `npm run test:integration`. PASS.
- [ ] **Step 7: Stage** `feat(auctions): wait for bidder authentication instead of failing settlement`.

---

## Slice G (separate ticket, optional): failure reason capture

Not part of HYR-70. `escrow_transactions.failure_code TEXT NULL`, filled by `markPaymentFailed` (decline reason, `action_expired`), plus a runbook query in `docs/runbooks/`. About 100 lines. Revisit the soft-decline retry schedule when the spec D10 trigger is met.

## Manual QA (after C, Stripe test mode)

1. `pm_card_authenticationRequired` saved, hold lapsed (cancel the hold PI), close -> email link in debug log.
2. Open `/pay/<token>`, complete the 3DS test challenge -> within a minute `AWAITING_PROOF`, paid emails.
3. Same, but leave it past the deadline (shorten the constant locally) -> PI canceled, `FAILED` row, runner-up or `PAYMENT_FAILED`.
4. Open the link of a bidder already replaced by a runner-up -> `recovery_closed`.

## Self-Review

- Spec coverage: D1/D6 Tasks 4-5; D2/D3 Tasks 1-3; D4 Task 2; D5 Task 17; D7 Task 11; D8 Tasks 12-13; D9 Tasks 7-10; D10 slice G; D11 Task 16; D12 Tasks 5, 6, 8; D13c Task 9.
- Placeholder scan: none left; Task 1 is an explicit spike with a stated decision rule.
- Type names consistent: `RecoveryIntent`, `retrieveRecoveryIntent`, `markActionRequired`, `ActionRequiredSettlement`, `AwaitingPayment`, `PaymentRecoveryTokenService`, `PaymentRecoverySession`, `paymentActionDeadline`.
