# HYR-75 Wire SCA Recovery and Defer on Failed Cancel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make `PAYMENT_ACTION_REQUIRED` reachable (HYR-70 slice C) and stop failing a bid, and promoting a runner-up, when cancelling a `requires_action` intent fails.

**Architecture:** Settlement (`settle-auctions.usecase.ts`) is the only place that decides what happens to an `authentication_required` or `requires_action` close-charge PI. Slice A turns a failed cancel into a deferred settlement. Slices C1 and C2 add the link email and the transition into the waiting state already served by the merged resolver (HYR-70 slice D).

**Tech Stack:** NestJS 12, ESM, Vitest, Prisma 6 (Postgres 16), `vitest-mock-extended`.

**Spec:** `docs/specs/2026-12-12-hyr-75-wire-sca-recovery-design.md` (builds on `docs/specs/2026-12-05-hyr-70-sca-recovery-design.md` and `docs/plans/2026-12-05-hyr-70-sca-recovery.md`, Tasks 16 and 17). This plan assumes every "recommended" answer in spec section 8. If the user changes one, stop and re-plan the affected slice.

## Proposed ticket split (stacked / parallel PRs)

Own scope is about 900 lines with tests, over the ~800 cap, so three PRs. All backend, no frontend. Prerequisites E and F are existing HYR-70 slices and are NOT part of these numbers.

| Slice | Layer / actor | Content | Est. lines (with tests) | Depends on |
|---|---|---|---|---|
| A | backend, settlement (system job) | cancel failure defers settlement, both discard sites | ~150 | none, mergeable now |
| C1 | backend, notifications | env, `action_required` message, notifier + token wiring, log redaction | ~350 | HYR-70 slice E (token service) |
| C2 | backend, settlement (system job) | transition into `PAYMENT_ACTION_REQUIRED`, window helper, earlier-charge routing, counters, int spec | ~400 | A, C1, Stripe spike, HYR-70 slice F deployed |
| (prereq) HYR-70 E | backend, public guest bidder | token service + `POST /payment-recoveries/session` | ~600 | spike |
| (prereq) HYR-70 F | web, public guest bidder | `/pay/[token]` page | ~350 | E contract |
| (prereq) Stripe spike | none | HYR-70 plan Task 1; needs an `sk_test` key | no code | none |

Order: A now. Spike, then E and F (parallel). C1 after E. C2 last. Slices A, C1 are dormant until C2 merges.

## Global Constraints

- Repo style: explicit return types on every function/method; no single-letter variables (loop counters `i`/`j`/`k` only); braces and body on its own line for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; constructor params `private readonly`; no comments unless a non-obvious why; no barrel files; numeric separators on literals of 5+ digits; no nested function declarations; no `!!`.
- Hexagonal split: `*.usecase.ts`, `settlement-notifier.ts`, `runner-up-fallback.ts` MUST NOT import Prisma (`npm run lint:arch`). Stripe only in `stripe.adapter.ts`.
- Branded types via `src/common/ids`, `src/common/stripe-ids`, `Cents`. Do not brand in services.
- Errors: snake_case codes; readable detail to the class `Logger` with ids only. Never log the recovery token, client secret or email.
- Tests: Vitest, nested `describe('when ...')` per condition, short `it` titles, shared setup in that `describe`'s `beforeEach`.
- Constant: `PAYMENT_ACTION_WINDOW_HOURS = 24`. Env (C1): `PAYMENT_RECOVERY_BASE_URL`.
- No new npm dependency.
- Commits: Conventional Commits, end with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Stage and stop for `/crit` before committing. Branch naming `hyr-75`; sub-slices `hyr-75-a`, `hyr-75-c1`, `hyr-75-c2`; never rename after the PR exists.
- Gate per slice: `npm run verify:fast` green; `npm run test:integration` when Postgres (port 5435) is reachable.

---

## Slice A: a failed cancel defers settlement

### Task 1: `cancelIntent` returns whether the cancel worked

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts` (`discardIntent` at ~288, call sites in `chargeSavedCard` ~221 and `resolveEarlierCharge` ~259)
- Test: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts` (describe `when the card needs authentication` ~544, `when the earlier charge needs authentication` ~848, and the `describe.each` at ~831)

**Interfaces:**
- Produces (private): `cancelIntent(settlement: Settlement, winner: WinningBid, paymentIntentId: StripePaymentIntentId): Promise<boolean>`; `true` when `cancelHold` resolved, `false` when it rejected (error already logged).
- Consumes: `StripeGateway.cancelHold(paymentIntentId): Promise<void>`, `Collection` (`{ outcome: 'pending' }` maps to `'deferred'` in `settle`).

- [ ] **Step 1: Update the failing tests.** In the `when the card needs authentication` block replace the existing `when the cancel fails` expectations (they currently assert `paymentFailed: 1` and a fallback call) with:

```ts
describe('when the cancel fails', () => {
  beforeEach(() => {
    stripe.cancelHold.mockRejectedValue(new Error('stripe down'));
  });

  it('defers the settlement', async () => {
    await expect(usecase.execute(now)).resolves.toEqual({
      paid: 0,
      paymentFailed: 0,
      handedOver: 0,
      deferred: 1,
    });
  });

  it('keeps the bid and promotes nobody', async () => {
    await usecase.execute(now);

    expect(fallback.fallBackFrom).not.toHaveBeenCalled();
    expect(db.markPaymentFailed).not.toHaveBeenCalled();
  });

  it('logs the failure with auction, bid and intent ids', async () => {
    await usecase.execute(now);

    expect(error).toHaveBeenCalledWith(expect.stringContaining('Auction auction-1 bid bid-1 close charge pi_charge'));
  });
});
```

Add the same three cases under `when the earlier charge needs authentication` (`findCloseCharges` returns `[earlier('requires_action')]`, `cancelHold` rejects). Remove `'requires_action'` from the `describe.each` list at ~831 only if its "fails the payer" test no longer holds without a resolving `cancelHold`; otherwise set `stripe.cancelHold.mockResolvedValue(undefined)` in its `beforeEach`. Add:

```ts
describe('when the earlier attempt succeeded after a failed cancel', () => {
  beforeEach(() => {
    stripe.findCloseCharges.mockResolvedValue([earlier('succeeded')]);
  });

  it('marks the auction paid on that intent', async () => {
    await usecase.execute(now);

    expect(db.markPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
  });
});
```

(that last case may already exist as the adoptable case; reuse it, do not duplicate.)

- [ ] **Step 2: Run to confirm failure.** `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`. Expected: the new `defers` and `keeps the bid` cases FAIL.

- [ ] **Step 3: Implement.** Replace `discardIntent` and its two call sites:

```ts
private async cancelIntent(
  settlement: Settlement,
  winner: WinningBid,
  paymentIntentId: StripePaymentIntentId,
): Promise<boolean> {
  try {
    await this.stripe.cancelHold(paymentIntentId);

    return true;
  } catch (cancelError) {
    this.logger.error(
      `Auction ${settlement.auctionId} bid ${winner.bidId} close charge ${paymentIntentId} could not be canceled, deferring: ${describeError(cancelError)}`,
    );

    return false;
  }
}
```

In `chargeSavedCard`:

```ts
if (charge.outcome === 'authentication_required') {
  if (!(await this.cancelIntent(settlement, winner, charge.paymentIntentId))) {
    return { outcome: 'pending' };
  }

  return { outcome: 'failed', failedPaymentIntentId: charge.paymentIntentId };
}
```

Same shape in `resolveEarlierCharge` for `earlier.status === 'requires_action'` with `earlier.id`. No inline `if` (braces, body on its own line, as above). Add one comment above the `return { outcome: 'pending' }`: `// failing the bid now could promote a runner-up while this intent is still payable`.

- [ ] **Step 4: Run to confirm pass.** `npx vitest run src/auctions/usecases/settle-auctions`. Expected: PASS, including `settle-auctions.usecase.db*` and the int specs untouched.

- [ ] **Step 5: Grep gate.** `grep -rn "cancelHold" src --include=*.ts | grep -v spec` and confirm no other `cancelHold(...).catch(` swallow in settlement code (adapter's own non-`requires_action` cancel stays, spec 4.1). Expected: only `cancelIntent` and the resolver's `cancelIntent` (which already rethrows).

- [ ] **Step 6: Gate and stage.** `npm run verify:fast`. Stage `fix(auctions): defer settlement when cancelling a requires_action intent fails`. Stop for `/crit`.

---

## Slice C1: link, message and env (starts after HYR-70 slice E merges)

### Task 2: env and link base

**Files:**
- Modify: `src/config/env.validation.ts` (+ `env.validation.spec.ts`), `.env.example`, `README.md`

**Interfaces:**
- Produces: `PAYMENT_RECOVERY_BASE_URL` on the validated env. Required `@IsUrl({ require_tld: false })`, trailing slash stripped (spec D11). If the user picks optional (spec Q2): `@IsOptional()`, typed `string | undefined`, and `undefined` means recovery off; Task 6 reads this.

- [ ] **Step 1: Failing tests:** missing value rejected (required variant) / accepted (optional variant); non-URL rejected; `https://app.example.com/` becomes `https://app.example.com`.
- [ ] **Step 2: Run** `npx vitest run src/config` -> FAIL.
- [ ] **Step 3: Implement** the property, the transform and the `.env.example` + README line.
- [ ] **Step 4: Run** -> PASS. **Step 5:** stage with Task 3 (same PR, separate logical commit allowed).

### Task 3: `action_required` message and notifier

**Files:**
- Modify: `src/notifications/notifier.ts` (kind `settlement_action_required_bidder`), `src/notifications/logging-notifier.adapter.ts` (+ spec): redact `/pay/<token>` to `/pay/***` when `NODE_ENV === 'production'`
- Modify: `settlement-messages.ts` (+ spec), `notification-context.ts`, `settlement-notifier.ts` (+ spec) in `src/auctions/usecases/settle-auctions/`
- Modify: the loader of `NotificationContext` (the `loadNotificationContext` db method) to read `paymentActionDeadlineAt`

**Interfaces:**
- Consumes (slice E): `PaymentRecoveryTokenService.issue(claims: { auctionId: AuctionId; bidId: BidId }, expiresAt: Date): string`.
- Produces: `SettlementOutcome` gains `'action_required'`. `NotificationContext` gains `actionDeadlineAt: Date | null` and `recoveryLink: string | null`. `settlementMessages('action_required', context)` returns exactly one message to the bidder, subject `Confirm your payment: {zone} sponsorship at {race}`, body with amount, deadline in the race timezone and the link; never an athlete message; no decline code. `SettlementNotifier.notify(auctionId, bidId, 'action_required')` issues the token with `actionDeadlineAt` and builds `${PAYMENT_RECOVERY_BASE_URL}/pay/${token}`; idempotency key `<auctionId>:<bidId>:settlement_action_required_bidder`.

- [ ] **Step 1: Failing tests:** template content, no athlete message, link present; notifier passes the stored deadline to the token service and never logs the token; `actionDeadlineAt === null` for `action_required` logs `error` and sends nothing; logging adapter redacts in production and keeps the link otherwise.
- [ ] **Step 2:** `npx vitest run src/notifications src/auctions/usecases/settle-auctions` -> FAIL.
- [ ] **Step 3:** implement. **Step 4:** run -> PASS.
- [ ] **Step 5:** `npm run verify:fast`. Stage `feat(auctions): email a payment confirmation link`. Stop for `/crit`.

---

## Slice C2: switch-on (starts after A, C1, spike, and HYR-70 slice F deployed)

### Task 4: payment action window

**Files:**
- Modify: `src/auctions/auction-window.ts`, `src/auctions/auction-window.spec.ts`

**Interfaces:**
- Produces: `export const PAYMENT_ACTION_WINDOW_HOURS = 24;` and `export function paymentActionDeadline(now: Date, raceDate: Date): Date` returning `min(now + 24 h, raceDate)`.

- [ ] **Step 1: Failing tests:**

```ts
describe('paymentActionDeadline', () => {
  describe('when the race is more than 24 hours away', () => {
    it('returns now plus 24 hours', () => {
      expect(paymentActionDeadline(new Date('2026-11-09T06:00:00Z'), new Date('2026-11-14T15:00:00Z'))).toEqual(
        new Date('2026-11-10T06:00:00Z'),
      );
    });
  });

  describe('when the race starts within 24 hours', () => {
    it('returns the race date', () => {
      expect(paymentActionDeadline(new Date('2026-11-14T06:00:00Z'), new Date('2026-11-14T15:00:00Z'))).toEqual(
        new Date('2026-11-14T15:00:00Z'),
      );
    });
  });
});
```

- [ ] **Step 2:** `npx vitest run src/auctions/auction-window.spec.ts` -> FAIL. **Step 3:** implement with `MILLIS_PER_HOUR` already in the file. **Step 4:** PASS.

### Task 5: settle transition into the waiting state

**Files:**
- Modify: `settle-auctions.usecase.ts` and `settle-auctions.usecase.spec.ts` (thread `now: Date` from `execute` through `settleOne` -> `settle` -> `collect` -> `chargeSavedCard` -> `resolveEarlierCharge`)
- Modify: `src/auctions/auction.service.ts` (+ spec), `src/auctions/auction-scheduler.task.ts` (+ spec): the `actionRequired` counter in the tick result and log line

**Interfaces:**
- Consumes: `paymentActionDeadline` (Task 4), `SettleAuctionsUsecaseDb.markActionRequired(input: { auctionId: AuctionId; paymentIntentId: StripePaymentIntentId; deadlineAt: Date }): Promise<boolean>` (exists), `SettlementNotifier.notify(auctionId, bidId, 'action_required')` (Task 3), `cancelIntent` (Task 1).
- Produces: `Collection` gains `{ outcome: 'action_required'; paymentIntentId: StripePaymentIntentId }`; `SettlementResult` gains `'action_required'`; `SettleTotals` gains `actionRequired: number`.

- [ ] **Step 1: Failing tests** (replace the old `when the card needs authentication` expectations that assert cancel + fallback; the Slice A deferral cases move under the `raceDate <= now` condition):

```ts
describe('when the card needs authentication', () => {
  beforeEach(() => {
    stripe.chargeSavedCard.mockResolvedValue({ outcome: 'authentication_required', paymentIntentId: chargePi });
    db.markActionRequired.mockResolvedValue(true);
  });

  it('moves the auction to waiting for the bidder with the window deadline', async () => {
    await usecase.execute(now);

    expect(db.markActionRequired).toHaveBeenCalledWith({
      auctionId,
      paymentIntentId: chargePi,
      deadlineAt: new Date('2026-11-10T06:00:00Z'),
    });
  });

  it('emails the bidder and leaves the intent alone', async () => {
    await usecase.execute(now);

    expect(notifier.notify).toHaveBeenCalledWith(auctionId, bidId, 'action_required');
    expect(stripe.cancelHold).not.toHaveBeenCalled();
    expect(fallback.fallBackFrom).not.toHaveBeenCalled();
  });

  it('counts it as action required', async () => {
    await expect(usecase.execute(now)).resolves.toEqual({
      paid: 0,
      paymentFailed: 0,
      handedOver: 0,
      deferred: 0,
      actionRequired: 1,
    });
  });

  describe('when another writer already moved the auction', () => {
    beforeEach(() => {
      db.markActionRequired.mockResolvedValue(false);
    });

    it('sends nothing and warns', async () => {
      await usecase.execute(now);

      expect(notifier.notify).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Auction auction-1'));
    });
  });

  describe('when markActionRequired throws', () => {
    beforeEach(() => {
      db.markActionRequired.mockRejectedValue(new Error('db down'));
    });

    it('defers the settlement', async () => {
      await expect(usecase.execute(now)).resolves.toMatchObject({ deferred: 1, actionRequired: 0 });
    });
  });

  describe('when the race has already started', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ raceDate: new Date('2026-11-09T05:00:00Z') }));
      stripe.cancelHold.mockResolvedValue(undefined);
    });

    it('cancels the intent and fails the payer without waiting', async () => {
      await usecase.execute(now);

      expect(stripe.cancelHold).toHaveBeenCalledWith(chargePi);
      expect(db.markActionRequired).not.toHaveBeenCalled();
      expect(fallback.fallBackFrom).toHaveBeenCalledWith(
        fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }),
      );
    });

    describe('when the cancel fails', () => {
      beforeEach(() => {
        stripe.cancelHold.mockRejectedValue(new Error('stripe down'));
      });

      it('defers instead of failing the bid', async () => {
        await expect(usecase.execute(now)).resolves.toMatchObject({ deferred: 1, paymentFailed: 0 });
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });
    });
  });
});

describe('when the earlier charge needs authentication', () => {
  beforeEach(() => {
    stripe.findCloseCharges.mockResolvedValue([earlier('requires_action')]);
    db.markActionRequired.mockResolvedValue(true);
  });

  it('waits for the bidder on that intent without charging again', async () => {
    await usecase.execute(now);

    expect(db.markActionRequired).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
    expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
    expect(stripe.cancelHold).not.toHaveBeenCalled();
  });
});
```

Every other expected `SettleTotals` literal in the spec gains `actionRequired: 0` (update helper if one exists, else mechanical edit). The `deferred` totals line in `AuctionService` spec and scheduler log spec gain the counter.

- [ ] **Step 2:** `npx vitest run src/auctions` -> FAIL.
- [ ] **Step 3: Implement.**

```ts
type Collection =
  | { outcome: 'paid'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'action_required'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'failed'; failedPaymentIntentId: StripePaymentIntentId | null }
  | { outcome: 'pending' };

private async awaitAuthentication(
  settlement: Settlement,
  winner: WinningBid,
  paymentIntentId: StripePaymentIntentId,
  now: Date,
): Promise<Collection> {
  if (settlement.raceDate.getTime() <= now.getTime()) {
    if (!(await this.cancelIntent(settlement, winner, paymentIntentId))) {
      return { outcome: 'pending' };
    }

    return { outcome: 'failed', failedPaymentIntentId: paymentIntentId };
  }

  return { outcome: 'action_required', paymentIntentId };
}
```

Both discard sites (`charge.outcome === 'authentication_required'`, `earlier.status === 'requires_action'`) become `return this.awaitAuthentication(settlement, winner, <pi>, now)`. In `settle`, before the `markPaid` step:

```ts
if (collection.outcome === 'action_required') {
  return this.enterWaiting(settlement, winner, collection.paymentIntentId, now);
}
```

```ts
private async enterWaiting(
  settlement: Settlement,
  winner: WinningBid,
  paymentIntentId: StripePaymentIntentId,
  now: Date,
): Promise<SettlementResult> {
  const moved = await this.db.markActionRequired({
    auctionId: settlement.auctionId,
    paymentIntentId,
    deadlineAt: paymentActionDeadline(now, settlement.raceDate),
  });

  if (!moved) {
    this.logger.warn(`Auction ${settlement.auctionId} was settled by another writer before waiting for the bidder`);

    return 'already_settled';
  }

  await this.notifier.notify(settlement.auctionId, winner.bidId, 'action_required');

  return 'action_required';
}
```

Add `actionRequired` to `SettleTotals`, to the zero-initialised literal in `execute`, and a counter branch in `settleOne`. Slice A's "cancel then pending" behaviour is retained inside `awaitAuthentication`, so Task 1's tests for the race-started condition keep passing under the new `describe`. If spec Q2 (optional env) is adopted: inject the validated env flag via the existing config provider and make `awaitAuthentication` take the `cancelIntent` branch when recovery is off; add one test per condition.

- [ ] **Step 4:** `npx vitest run src/auctions` -> PASS.

### Task 6: integration spec

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts` (446 lines now; add a describe, extract a helper if the file passes ~600), `src/auctions/usecases/resolve-payment-actions/payment-action.int.spec.ts`

- [ ] **Step 1:** Add: close with an expired hold and the fake gateway answering `authentication_required` -> auction `PAYMENT_ACTION_REQUIRED`, winning bid still `WON`, `paymentActionIntentId` and deadline set, `settlementClaimedAt` null, exactly one `settlement_action_required_bidder` message and none to the athlete. Then, chained: the resolver sees the PI `succeeded` -> `AWAITING_PROOF` + `CAPTURED` row; deadline passed -> fallback to a runner-up (auction back to `PAYMENT_PENDING`, columns cleared) and terminal `PAYMENT_FAILED` with no candidate. Add the HYR-71 variant: a pre-existing `requires_action` close charge found at settle -> same waiting state, no second PI created.
- [ ] **Step 2:** `npm run test:integration` (Postgres on 5435) -> FAIL then PASS after Task 5 is in.
- [ ] **Step 3:** `npm run verify:fast`. Stage `feat(auctions): wait for bidder authentication instead of failing settlement`. Stop for `/crit`.
- [ ] **Step 4 (manual, test mode):** with the spike cards (`pm_card_authenticationRequired`), run close -> link email in logs -> `/pay/<token>` -> authenticate -> next tick `AWAITING_PROOF`.

---

## Self-review

- Spec coverage: section 4.1 -> Task 1; 4.2 -> Tasks 4, 5, 6; 4.3 -> Tasks 2, 3; 4.4 (no new status/endpoint, counters) -> Task 5; section 5 tests -> each task; Q2 branch noted in Tasks 2 and 5; Q3 covered by the earlier-charge tests in Tasks 1, 5, 6.
- Placeholder scan: Tasks 2 and 3 describe tests and implementation in prose rather than code, because exact shapes depend on slice E's merged `PaymentRecoveryTokenService` signature; the executor must read it first (interface stated above). No TBD left otherwise.
- Type consistency: `cancelIntent` (Task 1) is reused in Task 5; `Collection`/`SettlementResult` `'action_required'` and `SettleTotals.actionRequired` are defined once in Task 5; `paymentActionDeadline` defined in Task 4 and consumed in Task 5.
