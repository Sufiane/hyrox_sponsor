# HYR-12: Auction close job: determine winner, capture winning hold - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After an auction closes with a winner, collect the winning bid's money: capture the bid-time hold, or charge the saved card fresh when the hold is gone, and record the result as `AWAITING_PROOF` or `PAYMENT_FAILED`.

**Architecture:** Close stays DB-only and now ends in `outcome PAYMENT_PENDING`. A new `SettleAuctionsUsecase` (task -> `AuctionService` -> usecase -> usecase db) runs right after close in the same tick, claims each `PAYMENT_PENDING` auction with a 5-minute lease, calls Stripe outside any transaction through two new gateway methods (`captureHold`, `chargeSavedCard`), and commits the escrow row plus the outcome change in one CAS transaction. Transient failures leave the lease to expire, which is the retry backoff.

**Tech Stack:** NestJS 12 (ESM), Prisma 6 (Postgres, port 5435 locally), Vitest + `vitest-mock-extended`, `stripe@23.1.0` (API `2026-10-28.endive`), `@nestjs/schedule` 12.0.2.

**Spec:** `docs/specs/2026-12-01-hyr-12-auction-close-capture-design.md`

**Open user decisions (spec S1, S2, S3, S7):** this plan implements the recommendations: S1 (a) separate settle phase with `PAYMENT_PENDING`; S2 always try capture first, release then fresh charge; S3 (a) terminal `PAYMENT_FAILED`, no runner-up, no decline retries; S7 no data migration. If the user picks differently: S1 (b) drops PR B's schema/lease and most of PR C (rewrite needed, re-plan); S1 (c) changes Task 9 only (own `@Interval` task instead of the close -> settle chain); S2 "honor `capture_before`" adds one branch in Task 7 (`hold.captureBefore <= now` skips `captureHold`); S3 (b)/(c) are new tickets, nothing here changes; S7 "migrate" adds one `UPDATE` to Task 3's migration.

## Ticket split (read first)

Backend only. Actor: the system job settling bidder payments. About 1_950 changed lines without docs, so four stacked PRs after the docs PR.

| PR | Branch | Tasks | Est. lines | Depends on |
|---|---|---|---|---|
| docs | `hyr-12` | spec + plan | docs only | none |
| A: gateway capture + charge | `hyr-12-a` (from `hyr-12`) | 1-2 | ~450 | none |
| B: settlement data | `hyr-12-b` (from `hyr-12`) | 3-5 | ~600 | none, parallel with A |
| C: settle usecase | `hyr-12-c` (from `hyr-12-b`, rebased on `hyr-12-a` once merged) | 6-7 | ~600 | A, B |
| D: wiring | `hyr-12-d` (from `hyr-12-c`) | 8-10 | ~350 | C |

A, B and C merged alone change no runtime behavior (methods, columns and a usecase with no caller). D switches close to `PAYMENT_PENDING` and runs settlement.

## Global Constraints

- Hexagonal split: `*.service.ts` / `*.usecase.ts` never import `@prisma/client` or `src/prisma/` (enforced by `npm run lint:arch`). Only `src/stripe/stripe.adapter.ts` imports `stripe`.
- Call direction: `AuctionSchedulerTask` -> `AuctionService` (thin delegate) -> `SettleAuctionsUsecase` -> `SettleAuctionsUsecaseDb`. The usecase may depend on `StripeGateway` and `EscrowTransactionService`, never on `AuctionService`.
- Explicit return types on every function/method. No single-letter names (except `i`/`j`/`k` in indexed loops). No inline `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block. No nested function declarations. No `!!`. Constructor parameter properties are `readonly`. Numeric separators on literals with 5+ digits. No barrel files. No comments unless a non-obvious why.
- Error codes are snake_case; readable detail goes to the class `Logger` (`warn` for declines / unavailable holds, `error` for deferred settlements and failed releases). Never log card brand, last4 or emails.
- Branded types: `Cents`, `AuctionId`, `BidId`, `BidderId`, `StripePaymentIntentId`, `StripeCustomerId`, `StripePaymentMethodId`. Cast only in `*.db.ts` / the adapter; use validating constructors (`cents`, `stripePaymentIntentId`, `stripeCustomerId`, `stripePaymentMethodId`, `bidderId`, `auctionId`). `BidId` has no constructor yet: cast `as BidId` in the db file, as `place-bid.usecase.db.ts` does.
- Money is cents end to end (`Bid.amountCents`). No dollar conversion. Currency `usd`. No application fee.
- Prisma fields use snake_case `@map`.
- Tests: Vitest, a nested `describe('when ...')` per branch, `it` titles state only the outcome, shared setup in that `describe`'s `beforeEach`.
- No new dependencies, no env vars.
- Commits: Conventional Commits, lowercase imperative (`feat(stripe): add hold capture and saved-card charge`). Per project workflow, stage and stop for the user's `/crit` before committing implementation work; commit locally only when a rebase needs it. Trailer: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Verify before calling a task done: `npm run lint && npm run lint:arch && npm run typecheck && npm test`; for `*.int.spec.ts`: `npm run test:integration` (local Postgres on 5435).

## File structure

PR A:
- Modify `src/stripe/stripe-gateway.ts` (types + two abstract methods)
- Modify `src/stripe/stripe.adapter.ts` (+ `stripe.adapter.spec.ts`)

PR B:
- Create `prisma/migrations/20261201090000_auction_settlement/migration.sql`; modify `prisma/schema.prisma`
- Create `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts` (+ `.usecase.db.spec.ts`, `.usecase.db.int.spec.ts`)

PR C:
- Create `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts` (+ `.usecase.spec.ts`), `settle-auctions.module.ts`

PR D:
- Modify `src/auctions/usecases/close-auctions/close-auctions.usecase.db.ts`, `close-auctions.usecase.ts` (+ both specs)
- Modify `src/bids/usecases/place-bid/place-bid.usecase.int.spec.ts` (close call + expected outcome)
- Modify `src/auctions/auction.service.ts` (+ spec), `src/auctions/auction-scheduler.task.ts` (+ spec), `src/auctions/auctions.module.ts`
- Create `src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts`
- Modify `README.md`, `docs/specs/2026-09-28-core-data-model-design.md` (outcome list)

---

## PR A: gateway capture + charge

### Task 1: `captureHold` on the port and adapter

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`
- Modify: `src/stripe/stripe.adapter.ts`
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Consumes: existing `cancelHold`, `call`, `toDomainError`, `errorField`, `describe` in the adapter; `Cents`.
- Produces (exported from `src/stripe/stripe-gateway.ts`):

```ts
export type HoldCapture = { outcome: 'captured' } | { outcome: 'hold_unavailable'; reason: string };

abstract captureHold(paymentIntentId: StripePaymentIntentId, amountCents: Cents): Promise<HoldCapture>;
```

- [ ] **Step 1: Write the failing tests**

In `src/stripe/stripe.adapter.spec.ts`, add `paymentIntentsCapture: vi.fn()` to `mocks` and `capture: mocks.paymentIntentsCapture` to the fake `paymentIntents`. Then add, inside `describe('StripeAdapter')`:

```ts
  describe('when capturing a hold', () => {
    const paymentIntentId = stripePaymentIntentId('pi_1');
    const amountCents = cents(5_500);

    describe('when stripe captures it', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockResolvedValue({ id: 'pi_1', status: 'succeeded' });
      });

      it('captures the full amount with a per-intent idempotency key', async () => {
        await adapter.captureHold(paymentIntentId, amountCents);

        expect(mocks.paymentIntentsCapture).toHaveBeenCalledWith(
          'pi_1',
          { amount_to_capture: 5_500 },
          { idempotencyKey: 'close-capture:pi_1' },
        );
      });

      it('reports captured', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({ outcome: 'captured' });
      });
    });

    describe('when the capture returns a non-succeeded intent', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockResolvedValue({ id: 'pi_1', status: 'processing' });
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });

    describe('when the intent is in an unexpected state', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'payment_intent_unexpected_state' }),
        );
      });

      describe('when it was already captured', () => {
        beforeEach(() => {
          mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'succeeded' });
        });

        it('reports captured', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({ outcome: 'captured' });
        });
      });

      describe('when it was canceled', () => {
        beforeEach(() => {
          mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'canceled' });
        });

        it('reports the hold unavailable with the stripe code', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({
            outcome: 'hold_unavailable',
            reason: 'payment_intent_unexpected_state',
          });
        });
      });

      describe('when it is in any other status', () => {
        beforeEach(() => {
          mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'processing' });
        });

        it('throws stripe_unavailable', async () => {
          await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(
            StripeUnavailableError,
          );
        });

        it('logs the intent and status at error level', async () => {
          await adapter.captureHold(paymentIntentId, amountCents).catch(() => undefined);

          expect(logError).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
          expect(logError).toHaveBeenCalledWith(expect.stringContaining('processing'));
        });
      });
    });

    describe('when the authorization expired', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'charge_expired_for_capture' }),
        );
        mocks.paymentIntentsRetrieve.mockResolvedValue({ id: 'pi_1', status: 'requires_capture' });
      });

      it('reports the hold unavailable', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).resolves.toEqual({
          outcome: 'hold_unavailable',
          reason: 'charge_expired_for_capture',
        });
      });
    });

    describe('when stripe is unreachable', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(StripeUnavailableError);
      });

      it('does not retrieve the intent', async () => {
        await adapter.captureHold(paymentIntentId, amountCents).catch(() => undefined);

        expect(mocks.paymentIntentsRetrieve).not.toHaveBeenCalled();
      });
    });

    describe('when the api key is rejected', () => {
      beforeEach(() => {
        mocks.paymentIntentsCapture.mockRejectedValue(stripeFailure('StripeAuthenticationError'));
      });

      it('throws stripe_misconfigured', async () => {
        await expect(adapter.captureHold(paymentIntentId, amountCents)).rejects.toBeInstanceOf(
          StripeMisconfiguredError,
        );
      });
    });
  });
```

If the spec file's `beforeEach` does not already reset mocks between tests, check for `vi.clearAllMocks()` / `mockReset` in the top-level `beforeEach`; the existing hold tests rely on it, so the new ones do too.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts`
Expected: FAIL, `adapter.captureHold is not a function` (and a typecheck error in the IDE).

- [ ] **Step 3: Add the port type and abstract method**

In `src/stripe/stripe-gateway.ts`, after `HoldAuthorization`:

```ts
export type HoldCapture = { outcome: 'captured' } | { outcome: 'hold_unavailable'; reason: string };
```

and in `StripeGateway`, after `cancelHold`:

```ts
  abstract captureHold(paymentIntentId: StripePaymentIntentId, amountCents: Cents): Promise<HoldCapture>;
```

- [ ] **Step 4: Implement in the adapter**

In `src/stripe/stripe.adapter.ts`, import `type HoldCapture` and `type Cents` (`import type { Cents } from '../common/money';`), add constants next to `UNUSABLE_PAYMENT_METHOD_PARAMS`:

```ts
const UNCAPTURABLE_HOLD_CODES: ReadonlySet<string> = new Set([
  'payment_intent_unexpected_state',
  'charge_expired_for_capture',
]);
const LAPSED_HOLD_STATUSES: ReadonlySet<string> = new Set(['canceled', 'requires_capture']);
```

and the method after `cancelHold`:

```ts
  async captureHold(paymentIntentId: StripePaymentIntentId, amountCents: Cents): Promise<HoldCapture> {
    const outcome = await this.client.paymentIntents
      .capture(
        paymentIntentId,
        { amount_to_capture: amountCents },
        { idempotencyKey: `close-capture:${paymentIntentId}` },
      )
      .then(
        (intent) => ({ intent, failure: null }),
        (error: unknown) => ({ intent: null, failure: error }),
      );

    if (outcome.intent !== null) {
      return this.requireSucceeded(paymentIntentId, outcome.intent.status);
    }

    const code = this.errorField(outcome.failure, 'code');

    if (code === null || !UNCAPTURABLE_HOLD_CODES.has(code)) {
      throw this.toDomainError('captureHold', outcome.failure);
    }

    const intent = await this.call('retrievePaymentIntent', () => this.client.paymentIntents.retrieve(paymentIntentId));

    if (intent.status === 'succeeded') {
      return { outcome: 'captured' };
    }

    if (LAPSED_HOLD_STATUSES.has(intent.status)) {
      this.logger.warn(`Stripe hold ${paymentIntentId} is no longer capturable (${code}, ${intent.status})`);

      return { outcome: 'hold_unavailable', reason: code };
    }

    this.logger.error(`Stripe hold ${paymentIntentId} cannot be captured from status ${intent.status}`);

    throw new StripeUnavailableError();
  }
```

and a private helper next to `toHoldAuthorization`:

```ts
  private requireSucceeded(paymentIntentId: StripePaymentIntentId, status: string): HoldCapture {
    if (status !== 'succeeded') {
      this.logger.error(`Stripe capture of ${paymentIntentId} returned status ${status}`);

      throw new StripeUnavailableError();
    }

    return { outcome: 'captured' };
  }
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts && npm run typecheck`
Expected: PASS. Typecheck may fail on mocks of `StripeGateway` elsewhere only if they are hand-written objects; `mockDeep` ones are fine. Fix any hand-written fake gateway (for example in `place-bid.usecase.int.spec.ts`) by adding `captureHold: async () => ({ outcome: 'captured' })`.

- [ ] **Step 6: Stage**

```bash
git add src/stripe/stripe-gateway.ts src/stripe/stripe.adapter.ts src/stripe/stripe.adapter.spec.ts
```

Stop for `/crit` at the end of PR A (after Task 2). Commit message: `feat(stripe): add hold capture to the gateway`.

### Task 2: `chargeSavedCard` on the port and adapter

**Files:**
- Modify: `src/stripe/stripe-gateway.ts`
- Modify: `src/stripe/stripe.adapter.ts`
- Test: `src/stripe/stripe.adapter.spec.ts`

**Interfaces:**
- Consumes: `holdRefusal`-style error helpers, `cancelHold`, `brandReturnedId`, `HOLD_CURRENCY`, `UNUSABLE_PAYMENT_METHOD_PARAMS`.
- Produces:

```ts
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

abstract chargeSavedCard(input: ChargeSavedCardInput): Promise<CardCharge>;
```

- [ ] **Step 1: Write the failing tests**

Add `bidId` to the `../common/ids` type import (`import type { BidId } from '../common/ids';`) in the spec and:

```ts
  describe('when charging a saved card', () => {
    const input = {
      customerId: stripeCustomerId('cus_1'),
      paymentMethodId: stripePaymentMethodId('pm_1'),
      amountCents: cents(5_500),
      auctionId: auctionId('auction-1'),
      bidId: 'bid-1' as BidId,
      bidderId: BIDDER,
    };

    describe('when the charge succeeds', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue({ id: 'pi_2', status: 'succeeded' });
      });

      it('creates a confirmed off-session automatic-capture card intent keyed by bid', async () => {
        await adapter.chargeSavedCard(input);

        expect(mocks.paymentIntentsCreate).toHaveBeenCalledWith(
          {
            amount: 5_500,
            currency: 'usd',
            customer: 'cus_1',
            payment_method: 'pm_1',
            allowed_payment_method_types: ['card'],
            confirm: true,
            off_session: true,
            metadata: {
              auctionId: 'auction-1',
              bidId: 'bid-1',
              bidderId: 'bidder-1',
              purpose: 'auction_close_charge',
            },
          },
          { idempotencyKey: 'close-charge:bid-1' },
        );
      });

      it('returns the branded intent id', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'charged',
          paymentIntentId: stripePaymentIntentId('pi_2'),
        });
      });
    });

    describe('when the intent needs customer action', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockResolvedValue({ id: 'pi_2', status: 'requires_action' });
        mocks.paymentIntentsCancel.mockResolvedValue({ id: 'pi_2', status: 'canceled' });
      });

      it('cancels the intent', async () => {
        await adapter.chargeSavedCard(input);

        expect(mocks.paymentIntentsCancel).toHaveBeenCalledWith('pi_2');
      });

      it('reports a decline with the status as reason', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'declined',
          paymentIntentId: stripePaymentIntentId('pi_2'),
          reason: 'requires_action',
        });
      });

      describe('when the cancel fails', () => {
        beforeEach(() => {
          mocks.paymentIntentsCancel.mockRejectedValue(stripeFailure('StripeConnectionError'));
        });

        it('still reports a decline', async () => {
          await expect(adapter.chargeSavedCard(input)).resolves.toMatchObject({ outcome: 'declined' });
        });
      });
    });

    describe('when the card is declined with an intent', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          Object.assign(
            stripeFailureWith('StripeCardError', { code: 'card_declined', decline_code: 'insufficient_funds' }),
            { payment_intent: { id: 'pi_3', status: 'requires_payment_method' } },
          ),
        );
      });

      it('reports the decline code and the failed intent', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'declined',
          paymentIntentId: stripePaymentIntentId('pi_3'),
          reason: 'insufficient_funds',
        });
      });
    });

    describe('when authentication is required', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeCardError', { code: 'authentication_required' }),
        );
      });

      it('reports a decline without an intent', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'declined',
          paymentIntentId: null,
          reason: 'authentication_required',
        });
      });
    });

    describe('when the error carries a malformed intent id', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          Object.assign(stripeFailureWith('StripeCardError', { code: 'card_declined' }), {
            payment_intent: { id: 'not-an-intent' },
          }),
        );
      });

      it('reports a decline without an intent', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toMatchObject({
          outcome: 'declined',
          paymentIntentId: null,
        });
      });
    });

    describe('when the payment method is rejected', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'resource_missing', param: 'payment_method' }),
        );
      });

      it('reports the payment method as unusable', async () => {
        await expect(adapter.chargeSavedCard(input)).resolves.toEqual({
          outcome: 'payment_method_unusable',
          reason: 'resource_missing',
        });
      });
    });

    describe('when the customer is missing', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(
          stripeFailureWith('StripeInvalidRequestError', { code: 'resource_missing', param: 'customer' }),
        );
      });

      it('throws stripe_request_rejected', async () => {
        await expect(adapter.chargeSavedCard(input)).rejects.toBeInstanceOf(StripeRejectedError);
      });
    });

    describe('when stripe is unreachable', () => {
      beforeEach(() => {
        mocks.paymentIntentsCreate.mockRejectedValue(stripeFailure('StripeConnectionError'));
      });

      it('throws stripe_unavailable', async () => {
        await expect(adapter.chargeSavedCard(input)).rejects.toBeInstanceOf(StripeUnavailableError);
      });
    });
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts`
Expected: FAIL, `adapter.chargeSavedCard is not a function`.

- [ ] **Step 3: Add the port types and abstract method**

In `src/stripe/stripe-gateway.ts` extend the ids import to `import type { AthleteId, AuctionId, BidderId, BidId } from '../common/ids';`, add after `HoldCapture`:

```ts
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
```

and in the class after `captureHold`:

```ts
  abstract chargeSavedCard(input: ChargeSavedCardInput): Promise<CardCharge>;
```

- [ ] **Step 4: Implement in the adapter**

Import `type CardCharge`, `type ChargeSavedCardInput`. Add the constant `const CLOSE_CHARGE_PURPOSE = 'auction_close_charge';`. Method after `captureHold`:

```ts
  async chargeSavedCard(input: ChargeSavedCardInput): Promise<CardCharge> {
    let intent: Stripe.PaymentIntent;

    try {
      intent = await this.client.paymentIntents.create(
        {
          amount: input.amountCents,
          currency: HOLD_CURRENCY,
          customer: input.customerId,
          payment_method: input.paymentMethodId,
          allowed_payment_method_types: ['card'],
          confirm: true,
          off_session: true,
          metadata: {
            auctionId: input.auctionId,
            bidId: input.bidId,
            bidderId: input.bidderId,
            purpose: CLOSE_CHARGE_PURPOSE,
          },
        },
        { idempotencyKey: `close-charge:${input.bidId}` },
      );
    } catch (error) {
      return this.chargeRefusal(error);
    }

    const paymentIntentId = this.brandReturnedId('payment intent', intent.id, stripePaymentIntentId);

    if (intent.status === 'succeeded') {
      return { outcome: 'charged', paymentIntentId };
    }

    this.logger.warn(`Stripe close charge ${paymentIntentId} ended in status ${intent.status}, canceling it`);
    await this.cancelHold(paymentIntentId).catch((error: unknown) => {
      this.logger.error(`Stripe close charge ${paymentIntentId} could not be canceled: ${this.describe(error)}`);
    });

    return { outcome: 'declined', paymentIntentId, reason: intent.status };
  }
```

Private helpers next to `holdRefusal`:

```ts
  private chargeRefusal(error: unknown): CardCharge {
    const type = this.errorType(error);
    const code = this.errorField(error, 'code');

    if (type === 'StripeCardError') {
      const reason = this.errorField(error, 'decline_code') ?? code ?? 'card_error';

      this.logger.warn(`Stripe declined a close charge (${reason}): ${this.describe(error)}`);

      return { outcome: 'declined', paymentIntentId: this.failedIntentId(error), reason };
    }

    const param = this.errorField(error, 'param');

    if (type === 'StripeInvalidRequestError' && param != null && UNUSABLE_PAYMENT_METHOD_PARAMS.has(param)) {
      this.logger.warn(`Stripe refused the close charge payment method (${code}, ${param}): ${this.describe(error)}`);

      return { outcome: 'payment_method_unusable', reason: code ?? 'invalid_payment_method' };
    }

    throw this.toDomainError('chargeSavedCard', error);
  }

  private failedIntentId(error: unknown): StripePaymentIntentId | null {
    if (!(error instanceof Error) || !('payment_intent' in error)) {
      return null;
    }

    const intent: unknown = error.payment_intent;

    if (intent == null || typeof intent !== 'object' || !('id' in intent) || typeof intent.id !== 'string') {
      return null;
    }

    try {
      return stripePaymentIntentId(intent.id);
    } catch {
      this.logger.warn(`Stripe close charge error carried a malformed intent id (${intent.id})`);

      return null;
    }
  }
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/stripe/stripe.adapter.spec.ts && npm run lint && npm run lint:arch && npm run typecheck && npm test`
Expected: PASS. Add `chargeSavedCard: async () => ({ outcome: 'payment_method_unusable', reason: 'unused' })` to any hand-written fake gateway the typecheck flags.

- [ ] **Step 6: Stage and stop**

```bash
git add src/stripe/stripe-gateway.ts src/stripe/stripe.adapter.ts src/stripe/stripe.adapter.spec.ts
```

PR A is ready: tell the user it is staged and they can run `/crit`. Commit message after approval: `feat(stripe): add hold capture and saved-card charge`.

---

## PR B: settlement data

### Task 3: Schema: settlement outcomes and lease columns

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261201090000_auction_settlement/migration.sql`

**Interfaces:**
- Produces: `AuctionOutcome.PAYMENT_PENDING`, `AuctionOutcome.PAYMENT_FAILED`; `Auction.settlementClaimedAt: Date | null`, `Auction.settlementAttempts: number`.

- [ ] **Step 1: Edit the schema**

In `enum AuctionOutcome`, after `NO_SALE`:

```prisma
  PAYMENT_PENDING
  PAYMENT_FAILED
```

In `model Auction`, after `processingFeeCents`:

```prisma
  settlementClaimedAt DateTime?      @map("settlement_claimed_at") @db.Timestamptz(3)
  settlementAttempts  Int            @default(0) @map("settlement_attempts")
```

(Run `npx prisma format` to realign columns.)

- [ ] **Step 2: Write the migration by hand**

`prisma/migrations/20261201090000_auction_settlement/migration.sql`:

```sql
ALTER TYPE "auction_outcome" ADD VALUE 'PAYMENT_PENDING';
ALTER TYPE "auction_outcome" ADD VALUE 'PAYMENT_FAILED';

ALTER TABLE "auctions" ADD COLUMN "settlement_claimed_at" TIMESTAMPTZ(3),
ADD COLUMN "settlement_attempts" INTEGER NOT NULL DEFAULT 0;
```

- [ ] **Step 3: Apply and verify there is no drift**

Run: `npx prisma migrate dev --skip-seed` against the 5435 database (it should apply the migration without generating a new one), then the shadow-database `migrate diff` procedure from `README.md`.
Expected: empty diff. `npx prisma generate` regenerates the client; `npm run typecheck` passes.

- [ ] **Step 4: Stage**

```bash
git add prisma/schema.prisma prisma/migrations/20261201090000_auction_settlement/migration.sql
```

### Task 4: `SettleAuctionsUsecaseDb` (unit)

**Files:**
- Create: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts`
- Test: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts`

**Interfaces:**
- Consumes: Task 3 columns and enum values; `cents`, `stripePaymentIntentId`, `stripeCustomerId`, `stripePaymentMethodId`, `bidderId`.
- Produces (exported from `settle-auctions.usecase.db.ts`):

```ts
export type WinningBid = { bidId: BidId; bidderId: BidderId; amountCents: Cents };
export type SavedCard = { customerId: StripeCustomerId; paymentMethodId: StripePaymentMethodId };
export type WinnerHold = { paymentIntentId: StripePaymentIntentId; amountCents: Cents; captureBefore: Date | null };
export type StaleHold = { bidId: BidId; paymentIntentId: StripePaymentIntentId; amountCents: Cents };
export type Settlement = {
  auctionId: AuctionId;
  raceDate: Date;
  attempt: number;
  winner: WinningBid | null;
  card: SavedCard | null;
  hold: WinnerHold | null;
  staleHolds: StaleHold[];
};
export type PaidSettlement = {
  auctionId: AuctionId;
  bidId: BidId;
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
  proofDeadlineAt: Date;
};
export type FailedSettlement = { auctionId: AuctionId; failedCharge: StaleHold | null };

class SettleAuctionsUsecaseDb {
  findPending(staleBefore: Date, after: AuctionId | null, limit: number): Promise<AuctionId[]>;
  claim(auctionId: AuctionId, now: Date, staleBefore: Date): Promise<boolean>;
  loadSettlement(auctionId: AuctionId): Promise<Settlement | null>;
  markPaid(paid: PaidSettlement): Promise<boolean>;
  markPaymentFailed(failed: FailedSettlement): Promise<boolean>;
}
```

`failedCharge` reuses the `StaleHold` shape (`{ bidId, paymentIntentId, amountCents }`), which is also structurally `HoldRelease` for `EscrowTransactionService.releaseHold`.

- [ ] **Step 1: Write the failing tests**

`src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts`:

```ts
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const auctionId = 'auction-1' as AuctionId;

function escrowRow(type: string, paymentIntentId: string, captureBefore: Date | null = null): object {
  return { stripePaymentIntentId: paymentIntentId, type, amountCents: 5_000, captureBefore };
}

function bidRow(id: string, status: 'WON' | 'LOST', latest: object | null, card = true): object {
  return {
    id,
    bidderId: `bidder-${id}`,
    amountCents: 5_000,
    status,
    bidder: card
      ? { stripeCustomerId: 'cus_1', defaultPaymentMethodId: 'pm_1' }
      : { stripeCustomerId: 'cus_1', defaultPaymentMethodId: null },
    escrowTransactions: latest === null ? [] : [latest],
  };
}

describe('SettleAuctionsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let tx: DeepMockProxy<PrismaService>;
  let db: SettleAuctionsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    tx = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((callback: (client: unknown) => unknown) => callback(tx)) as never);
    db = new SettleAuctionsUsecaseDb(prisma);
  });

  describe('findPending', () => {
    beforeEach(() => {
      prisma.auction.findMany.mockResolvedValue([{ id: 'auction-1' }] as never);
    });

    it('selects closed auctions awaiting payment whose lease is free', async () => {
      await db.findPending(staleBefore, null, 100);

      expect(prisma.auction.findMany).toHaveBeenCalledWith({
        where: {
          status: 'CLOSED',
          outcome: 'PAYMENT_PENDING',
          OR: [{ settlementClaimedAt: null }, { settlementClaimedAt: { lte: staleBefore } }],
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: 100,
      });
    });

    it('returns the ids', async () => {
      await expect(db.findPending(staleBefore, null, 100)).resolves.toEqual(['auction-1']);
    });

    describe('when paging after an id', () => {
      it('uses the cursor', async () => {
        await db.findPending(staleBefore, 'auction-0' as AuctionId, 100);

        expect(prisma.auction.findMany).toHaveBeenCalledWith(
          expect.objectContaining({ cursor: { id: 'auction-0' }, skip: 1 }),
        );
      });
    });
  });

  describe('claim', () => {
    describe('when the lease is free', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 1 });
      });

      it('takes the lease and counts the attempt under the pending predicate', async () => {
        await db.claim(auctionId, now, staleBefore);

        expect(prisma.auction.updateMany).toHaveBeenCalledWith({
          where: {
            id: auctionId,
            status: 'CLOSED',
            outcome: 'PAYMENT_PENDING',
            OR: [{ settlementClaimedAt: null }, { settlementClaimedAt: { lte: staleBefore } }],
          },
          data: { settlementClaimedAt: now, settlementAttempts: { increment: 1 } },
        });
      });

      it('returns true', async () => {
        await expect(db.claim(auctionId, now, staleBefore)).resolves.toBe(true);
      });
    });

    describe('when another instance holds the lease', () => {
      beforeEach(() => {
        prisma.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.claim(auctionId, now, staleBefore)).resolves.toBe(false);
      });
    });
  });

  describe('loadSettlement', () => {
    describe('when the auction is gone', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toBeNull();
      });
    });

    describe('when the winner holds an authorization and a loser was never released', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 2,
          raceEntry: { raceDate },
          bids: [
            bidRow('bid-1', 'WON', escrowRow('AUTHORIZED', 'pi_1', new Date('2026-11-12T00:00:00Z'))),
            bidRow('bid-2', 'LOST', escrowRow('AUTHORIZED', 'pi_2')),
            bidRow('bid-3', 'LOST', escrowRow('VOIDED', 'pi_3')),
          ],
        } as never);
      });

      it('reads won and lost bids with their latest escrow row', async () => {
        await db.loadSettlement(auctionId);

        expect(prisma.auction.findUnique).toHaveBeenCalledWith({
          where: { id: auctionId },
          select: {
            id: true,
            settlementAttempts: true,
            raceEntry: { select: { raceDate: true } },
            bids: {
              where: { status: { in: ['WON', 'LOST'] } },
              select: {
                id: true,
                bidderId: true,
                amountCents: true,
                status: true,
                bidder: { select: { stripeCustomerId: true, defaultPaymentMethodId: true } },
                escrowTransactions: {
                  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                  take: 1,
                  select: { stripePaymentIntentId: true, type: true, amountCents: true, captureBefore: true },
                },
              },
            },
          },
        });
      });

      it('returns the branded settlement', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toEqual({
          auctionId,
          raceDate,
          attempt: 2,
          winner: { bidId: 'bid-1', bidderId: 'bidder-bid-1', amountCents: 5_000 },
          card: { customerId: 'cus_1', paymentMethodId: 'pm_1' },
          hold: {
            paymentIntentId: 'pi_1',
            amountCents: 5_000,
            captureBefore: new Date('2026-11-12T00:00:00Z'),
          },
          staleHolds: [{ bidId: 'bid-2', paymentIntentId: 'pi_2', amountCents: 5_000 }],
        });
      });
    });

    describe('when the winner hold was already voided', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 1,
          raceEntry: { raceDate },
          bids: [bidRow('bid-1', 'WON', escrowRow('VOIDED', 'pi_1'))],
        } as never);
      });

      it('returns no hold', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ hold: null });
      });
    });

    describe('when the winner has no saved card', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 1,
          raceEntry: { raceDate },
          bids: [bidRow('bid-1', 'WON', null, false)],
        } as never);
      });

      it('returns no card and no hold', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ card: null, hold: null });
      });
    });

    describe('when no bid won', () => {
      beforeEach(() => {
        prisma.auction.findUnique.mockResolvedValue({
          id: 'auction-1',
          settlementAttempts: 1,
          raceEntry: { raceDate },
          bids: [],
        } as never);
      });

      it('returns no winner and no card', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ winner: null, card: null, hold: null });
      });
    });
  });

  describe('markPaid', () => {
    const paid = {
      auctionId,
      bidId: 'bid-1' as BidId,
      paymentIntentId: stripePaymentIntentId('pi_1'),
      amountCents: cents(5_000),
      proofDeadlineAt: new Date('2026-11-16T15:00:00Z'),
    };

    beforeEach(() => {
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    it('records CAPTURED and skips duplicates', async () => {
      await db.markPaid(paid);

      expect(tx.escrowTransaction.createMany).toHaveBeenCalledWith({
        data: [{ bidId: 'bid-1', stripePaymentIntentId: 'pi_1', type: 'CAPTURED', amountCents: 5_000 }],
        skipDuplicates: true,
      });
    });

    it('moves the pending auction to awaiting proof and frees the lease', async () => {
      await db.markPaid(paid);

      expect(tx.auction.updateMany).toHaveBeenCalledWith({
        where: { id: auctionId, outcome: 'PAYMENT_PENDING' },
        data: { outcome: 'AWAITING_PROOF', proofDeadlineAt: paid.proofDeadlineAt, settlementClaimedAt: null },
      });
    });

    it('returns true', async () => {
      await expect(db.markPaid(paid)).resolves.toBe(true);
    });

    describe('when the auction already left PAYMENT_PENDING', () => {
      beforeEach(() => {
        tx.auction.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.markPaid(paid)).resolves.toBe(false);
      });
    });
  });

  describe('markPaymentFailed', () => {
    beforeEach(() => {
      tx.auction.updateMany.mockResolvedValue({ count: 1 });
    });

    describe('when a failed charge is known', () => {
      const failedCharge = { bidId: 'bid-1' as BidId, paymentIntentId: stripePaymentIntentId('pi_9'), amountCents: cents(5_000) };

      it('records FAILED and skips duplicates', async () => {
        await db.markPaymentFailed({ auctionId, failedCharge });

        expect(tx.escrowTransaction.createMany).toHaveBeenCalledWith({
          data: [{ bidId: 'bid-1', stripePaymentIntentId: 'pi_9', type: 'FAILED', amountCents: 5_000 }],
          skipDuplicates: true,
        });
      });

      it('moves the pending auction to PAYMENT_FAILED and frees the lease', async () => {
        await db.markPaymentFailed({ auctionId, failedCharge });

        expect(tx.auction.updateMany).toHaveBeenCalledWith({
          where: { id: auctionId, outcome: 'PAYMENT_PENDING' },
          data: { outcome: 'PAYMENT_FAILED', settlementClaimedAt: null },
        });
      });
    });

    describe('when there is no failed charge', () => {
      it('writes no escrow row', async () => {
        await db.markPaymentFailed({ auctionId, failedCharge: null });

        expect(tx.escrowTransaction.createMany).not.toHaveBeenCalled();
      });

      it('returns true', async () => {
        await expect(db.markPaymentFailed({ auctionId, failedCharge: null })).resolves.toBe(true);
      });
    });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts`
Expected: FAIL, cannot resolve `./settle-auctions.usecase.db`.

- [ ] **Step 3: Implement**

`src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts`:

```ts
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { auctionId as toAuctionId, bidderId as toBidderId, type AuctionId, type BidderId, type BidId } from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import {
  stripeCustomerId,
  stripePaymentIntentId,
  stripePaymentMethodId,
  type StripeCustomerId,
  type StripePaymentIntentId,
  type StripePaymentMethodId,
} from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

export type WinningBid = { bidId: BidId; bidderId: BidderId; amountCents: Cents };
export type SavedCard = { customerId: StripeCustomerId; paymentMethodId: StripePaymentMethodId };
export type WinnerHold = { paymentIntentId: StripePaymentIntentId; amountCents: Cents; captureBefore: Date | null };
export type StaleHold = { bidId: BidId; paymentIntentId: StripePaymentIntentId; amountCents: Cents };
export type Settlement = {
  auctionId: AuctionId;
  raceDate: Date;
  attempt: number;
  winner: WinningBid | null;
  card: SavedCard | null;
  hold: WinnerHold | null;
  staleHolds: StaleHold[];
};
export type PaidSettlement = {
  auctionId: AuctionId;
  bidId: BidId;
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
  proofDeadlineAt: Date;
};
export type FailedSettlement = { auctionId: AuctionId; failedCharge: StaleHold | null };

type LatestEscrow = {
  stripePaymentIntentId: string;
  type: string;
  amountCents: number;
  captureBefore: Date | null;
};

type SettlementBid = {
  id: string;
  bidderId: string;
  amountCents: number;
  status: string;
  bidder: { stripeCustomerId: string | null; defaultPaymentMethodId: string | null };
  escrowTransactions: LatestEscrow[];
};

function leaseFree(staleBefore: Date): Prisma.AuctionWhereInput {
  return { OR: [{ settlementClaimedAt: null }, { settlementClaimedAt: { lte: staleBefore } }] };
}

function activeAuthorization(bid: SettlementBid): LatestEscrow | null {
  const latest = bid.escrowTransactions[0];

  return latest?.type === 'AUTHORIZED' ? latest : null;
}

function savedCard(bid: SettlementBid): SavedCard | null {
  const { stripeCustomerId: customerId, defaultPaymentMethodId: paymentMethodId } = bid.bidder;

  if (customerId == null || paymentMethodId == null) {
    return null;
  }

  return { customerId: stripeCustomerId(customerId), paymentMethodId: stripePaymentMethodId(paymentMethodId) };
}

@Injectable()
export class SettleAuctionsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findPending(staleBefore: Date, after: AuctionId | null, limit: number): Promise<AuctionId[]> {
    const auctions = await this.prisma.auction.findMany({
      where: { status: 'CLOSED', outcome: 'PAYMENT_PENDING', ...leaseFree(staleBefore) },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
      ...(after === null ? {} : { cursor: { id: after }, skip: 1 }),
    });

    return auctions.map((auction) => toAuctionId(auction.id));
  }

  async claim(auctionId: AuctionId, now: Date, staleBefore: Date): Promise<boolean> {
    const claimed = await this.prisma.auction.updateMany({
      where: { id: auctionId, status: 'CLOSED', outcome: 'PAYMENT_PENDING', ...leaseFree(staleBefore) },
      data: { settlementClaimedAt: now, settlementAttempts: { increment: 1 } },
    });

    return claimed.count === 1;
  }

  async loadSettlement(auctionId: AuctionId): Promise<Settlement | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: {
        id: true,
        settlementAttempts: true,
        raceEntry: { select: { raceDate: true } },
        bids: {
          where: { status: { in: ['WON', 'LOST'] } },
          select: {
            id: true,
            bidderId: true,
            amountCents: true,
            status: true,
            bidder: { select: { stripeCustomerId: true, defaultPaymentMethodId: true } },
            escrowTransactions: {
              orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              take: 1,
              select: { stripePaymentIntentId: true, type: true, amountCents: true, captureBefore: true },
            },
          },
        },
      },
    });

    if (!auction) {
      return null;
    }

    const won = auction.bids.find((bid) => bid.status === 'WON') ?? null;
    const winnerHold = won === null ? null : activeAuthorization(won);

    return {
      auctionId,
      raceDate: auction.raceEntry.raceDate,
      attempt: auction.settlementAttempts,
      winner:
        won === null
          ? null
          : { bidId: won.id as BidId, bidderId: toBidderId(won.bidderId), amountCents: cents(won.amountCents) },
      card: won === null ? null : savedCard(won),
      hold:
        winnerHold === null
          ? null
          : {
              paymentIntentId: stripePaymentIntentId(winnerHold.stripePaymentIntentId),
              amountCents: cents(winnerHold.amountCents),
              captureBefore: winnerHold.captureBefore,
            },
      staleHolds: auction.bids
        .filter((bid) => bid.status === 'LOST')
        .flatMap((bid) => {
          const hold = activeAuthorization(bid);

          return hold === null
            ? []
            : [
                {
                  bidId: bid.id as BidId,
                  paymentIntentId: stripePaymentIntentId(hold.stripePaymentIntentId),
                  amountCents: cents(hold.amountCents),
                },
              ];
        }),
    };
  }

  markPaid(paid: PaidSettlement): Promise<boolean> {
    return this.prisma.$transaction(async (tx): Promise<boolean> => {
      await tx.escrowTransaction.createMany({
        data: [
          {
            bidId: paid.bidId,
            stripePaymentIntentId: paid.paymentIntentId,
            type: 'CAPTURED',
            amountCents: paid.amountCents,
          },
        ],
        skipDuplicates: true,
      });
      const moved = await tx.auction.updateMany({
        where: { id: paid.auctionId, outcome: 'PAYMENT_PENDING' },
        data: { outcome: 'AWAITING_PROOF', proofDeadlineAt: paid.proofDeadlineAt, settlementClaimedAt: null },
      });

      return moved.count === 1;
    });
  }

  markPaymentFailed(failed: FailedSettlement): Promise<boolean> {
    return this.prisma.$transaction(async (tx): Promise<boolean> => {
      if (failed.failedCharge !== null) {
        await tx.escrowTransaction.createMany({
          data: [
            {
              bidId: failed.failedCharge.bidId,
              stripePaymentIntentId: failed.failedCharge.paymentIntentId,
              type: 'FAILED',
              amountCents: failed.failedCharge.amountCents,
            },
          ],
          skipDuplicates: true,
        });
      }

      const moved = await tx.auction.updateMany({
        where: { id: failed.auctionId, outcome: 'PAYMENT_PENDING' },
        data: { outcome: 'PAYMENT_FAILED', settlementClaimedAt: null },
      });

      return moved.count === 1;
    });
  }
}
```

Notes for the implementer: `leaseFree` returns `Prisma.AuctionWhereInput` (type-only `@prisma/client` import, allowed in a `.db.ts`). The `as BidId` casts follow `place-bid.usecase.db.ts` (no `bidId()` constructor exists). The `flatMap` callback is an inline typed arrow, so no explicit return type is needed.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts && npm run lint && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Stage**

```bash
git add src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.ts src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.spec.ts
```

### Task 5: `SettleAuctionsUsecaseDb` against Postgres

**Files:**
- Test: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.int.spec.ts`

**Interfaces:**
- Consumes: Task 4 class; `createThrowawayDatabase`, `createAthlete`, `createRaceEntry`, `createAuction`, `createBidder` from `src/testing`.

- [ ] **Step 1: Write the integration spec**

```ts
import type { AuctionId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const FIVE_MINUTES_MILLIS = 300_000;

describe.skipIf(!reachable)('SettleAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: SettleAuctionsUsecaseDb;
  let auctionId: AuctionId;
  let wonBidId: BidId;
  let lostBidId: BidId;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new SettleAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    const auction = await createAuction(prisma, {
      status: 'CLOSED',
      outcome: 'PAYMENT_PENDING',
      closeAt: new Date(Date.now() - 60_000),
    });
    auctionId = auction.id as AuctionId;
    const winner = await createBidder(prisma, { stripeCustomerId: `cus_${auction.id}`, defaultPaymentMethodId: 'pm_1' });
    const loser = await createBidder(prisma);
    const lost = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: loser.id, amountCents: 4_000, status: 'LOST' },
    });
    const won = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: winner.id, amountCents: 5_000, status: 'WON' },
    });
    wonBidId = won.id as BidId;
    lostBidId = lost.id as BidId;
    await prisma.escrowTransaction.create({
      data: { bidId: lost.id, stripePaymentIntentId: `pi_lost_${auction.id}`, type: 'AUTHORIZED', amountCents: 4_000 },
    });
    await prisma.escrowTransaction.create({
      data: { bidId: won.id, stripePaymentIntentId: `pi_won_${auction.id}`, type: 'AUTHORIZED', amountCents: 5_000 },
    });
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when two instances claim at once', () => {
    it('lets exactly one win', async () => {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

      const results = await Promise.all([
        db.claim(auctionId, now, staleBefore),
        db.claim(auctionId, now, staleBefore),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });
  });

  describe('when the lease is older than the stale cutoff', () => {
    it('can be claimed again and counts both attempts', async () => {
      const first = new Date(Date.now() - 2 * FIVE_MINUTES_MILLIS);
      await db.claim(auctionId, first, new Date(first.getTime() - FIVE_MINUTES_MILLIS));
      const now = new Date();

      await expect(db.claim(auctionId, now, new Date(now.getTime() - FIVE_MINUTES_MILLIS))).resolves.toBe(true);
      await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ attempt: 2 });
    });
  });

  describe('when loading a settlement', () => {
    it('finds the winner hold, the card and the unreleased loser', async () => {
      const settlement = await db.loadSettlement(auctionId);

      expect(settlement).toMatchObject({
        winner: { bidId: wonBidId, amountCents: 5_000 },
        card: { paymentMethodId: 'pm_1' },
        hold: { paymentIntentId: `pi_won_${auctionId}` },
        staleHolds: [{ bidId: lostBidId, paymentIntentId: `pi_lost_${auctionId}` }],
      });
    });

    describe('when the winner hold was voided later', () => {
      beforeEach(async () => {
        await prisma.escrowTransaction.create({
          data: { bidId: wonBidId, stripePaymentIntentId: `pi_won_${auctionId}`, type: 'VOIDED', amountCents: 5_000 },
        });
      });

      it('returns no hold', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ hold: null });
      });
    });
  });

  describe('when marked paid twice', () => {
    it('keeps one CAPTURED row and reports the second write as stale', async () => {
      const paid = {
        auctionId,
        bidId: wonBidId,
        paymentIntentId: stripePaymentIntentId(`pi_won_${auctionId}`),
        amountCents: cents(5_000),
        proofDeadlineAt: new Date('2026-11-16T15:00:00Z'),
      };

      await expect(db.markPaid(paid)).resolves.toBe(true);
      await expect(db.markPaid(paid)).resolves.toBe(false);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.count({ where: { bidId: wonBidId, type: 'CAPTURED' } });

      expect(auction).toMatchObject({ outcome: 'AWAITING_PROOF', settlementClaimedAt: null });
      expect(auction.proofDeadlineAt).toEqual(paid.proofDeadlineAt);
      expect(captured).toBe(1);
    });
  });

  describe('when marked failed with a declined intent', () => {
    it('records FAILED and the outcome', async () => {
      await db.markPaymentFailed({
        auctionId,
        failedCharge: { bidId: wonBidId, paymentIntentId: stripePaymentIntentId(`pi_new_${auctionId}`), amountCents: cents(5_000) },
      });

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const failed = await prisma.escrowTransaction.count({ where: { bidId: wonBidId, type: 'FAILED' } });

      expect(auction.outcome).toBe('PAYMENT_FAILED');
      expect(failed).toBe(1);
    });
  });

  describe('when the auction is already settled', () => {
    beforeEach(async () => {
      await prisma.auction.update({ where: { id: auctionId }, data: { outcome: 'AWAITING_PROOF' } });
    });

    it('is not pending', async () => {
      const now = new Date();

      await expect(db.findPending(now, null, 100)).resolves.not.toContain(auctionId);
    });
  });
});
```

- [ ] **Step 2: Run it**

Run: `npm run test:integration -- src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.int.spec.ts`
Expected: PASS (Task 3 migration applied by the throwaway database). If it fails because the throwaway database does not apply migrations in order, check `src/testing/throwaway-database.ts` and fix the spec, not the migration.

- [ ] **Step 3: Full verify and stop**

Run: `npm run lint && npm run lint:arch && npm run typecheck && npm test && npm run test:integration`
Expected: PASS.

```bash
git add src/auctions/usecases/settle-auctions/settle-auctions.usecase.db.int.spec.ts
```

PR B is ready for `/crit`. Commit messages after approval: `feat(auctions): add settlement outcomes and lease columns`, `feat(auctions): add settlement queries`.

---

## PR C: settle usecase

### Task 6: Settle usecase: claim, capture, mark paid, defer on error

**Files:**
- Create: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts`
- Create: `src/auctions/usecases/settle-auctions/settle-auctions.module.ts`
- Test: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`

**Interfaces:**
- Consumes: Task 4 db types; `StripeGateway.captureHold` / `chargeSavedCard` (Tasks 1-2); `EscrowTransactionService.releaseHold(release: { bidId; paymentIntentId; amountCents }): Promise<void>`; `proofDeadline(raceDate: Date): Date` from `src/auctions/auction-window.ts`; `processInBatches` and `BATCH_SIZE` from `src/auctions/process-in-batches.ts`.
- Produces:

```ts
export const SETTLEMENT_LEASE_MILLIS = 300_000;
export type SettleTotals = { paid: number; paymentFailed: number; deferred: number };
class SettleAuctionsUsecase { execute(now: Date): Promise<SettleTotals> }
class SettleAuctionsModule {} // exports SettleAuctionsUsecase
```

- [ ] **Step 1: Write the failing tests (capture path, claim, defer, paging)**

`src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`:

```ts
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AuctionId, BidderId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { StripeUnavailableError } from '../../../common/stripe-errors';
import { stripeCustomerId, stripePaymentIntentId, stripePaymentMethodId } from '../../../common/stripe-ids';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { BATCH_SIZE } from '../../process-in-batches';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb, type Settlement } from './settle-auctions.usecase.db';

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const proofDeadlineAt = new Date('2026-11-16T15:00:00Z');
const auctionId = 'auction-1' as AuctionId;
const bidId = 'bid-1' as BidId;
const holdPi = stripePaymentIntentId('pi_hold');
const chargePi = stripePaymentIntentId('pi_charge');

function settlement(overrides: Partial<Settlement> = {}): Settlement {
  return {
    auctionId,
    raceDate,
    attempt: 1,
    winner: { bidId, bidderId: 'bidder-1' as BidderId, amountCents: cents(5_000) },
    card: { customerId: stripeCustomerId('cus_1'), paymentMethodId: stripePaymentMethodId('pm_1') },
    hold: { paymentIntentId: holdPi, amountCents: cents(5_000), captureBefore: new Date('2026-11-12T00:00:00Z') },
    staleHolds: [],
    ...overrides,
  };
}

describe('SettleAuctionsUsecase', () => {
  let db: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let escrow: DeepMockProxy<EscrowTransactionService>;
  let usecase: SettleAuctionsUsecase;
  let error: MockInstance;
  let warn: MockInstance;

  beforeEach(async () => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<SettleAuctionsUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    escrow = mockDeep<EscrowTransactionService>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        SettleAuctionsUsecase,
        { provide: SettleAuctionsUsecaseDb, useValue: db },
        { provide: StripeGateway, useValue: stripe },
        { provide: EscrowTransactionService, useValue: escrow },
      ],
    }).compile();
    usecase = moduleRef.get(SettleAuctionsUsecase);
    db.findPending.mockResolvedValueOnce([auctionId]).mockResolvedValue([]);
    db.claim.mockResolvedValue(true);
    db.markPaid.mockResolvedValue(true);
    db.markPaymentFailed.mockResolvedValue(true);
    escrow.releaseHold.mockResolvedValue(undefined);
  });

  afterEach(() => {
    error.mockRestore();
    warn.mockRestore();
  });

  it('looks for pending auctions whose lease is older than five minutes', async () => {
    db.loadSettlement.mockResolvedValue(settlement());
    stripe.captureHold.mockResolvedValue({ outcome: 'captured' });

    await usecase.execute(now);

    expect(db.findPending).toHaveBeenCalledWith(staleBefore, null, BATCH_SIZE);
    expect(db.claim).toHaveBeenCalledWith(auctionId, now, staleBefore);
  });

  describe('when another instance holds the lease', () => {
    beforeEach(() => {
      db.claim.mockResolvedValue(false);
    });

    it('touches neither stripe nor the settlement', async () => {
      const totals = await usecase.execute(now);

      expect(db.loadSettlement).not.toHaveBeenCalled();
      expect(stripe.captureHold).not.toHaveBeenCalled();
      expect(totals).toEqual({ paid: 0, paymentFailed: 0, deferred: 0 });
    });
  });

  describe('when the winner hold captures', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement());
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('captures the winning amount on the hold', async () => {
      await usecase.execute(now);

      expect(stripe.captureHold).toHaveBeenCalledWith(holdPi, 5_000);
    });

    it('marks the auction paid with the proof deadline 48 hours after the race', async () => {
      await usecase.execute(now);

      expect(db.markPaid).toHaveBeenCalledWith({
        auctionId,
        bidId,
        paymentIntentId: holdPi,
        amountCents: 5_000,
        proofDeadlineAt,
      });
    });

    it('does not charge the card', async () => {
      await usecase.execute(now);

      expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
    });

    it('counts it paid', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paid: 1, paymentFailed: 0, deferred: 0 });
    });

    describe('when another writer settled it first', () => {
      beforeEach(() => {
        db.markPaid.mockResolvedValue(false);
      });

      it('counts nothing', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({ paid: 0, paymentFailed: 0, deferred: 0 });
      });
    });
  });

  describe('when stripe is unavailable', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ attempt: 3 }));
      stripe.captureHold.mockRejectedValue(new StripeUnavailableError());
    });

    it('writes no terminal state', async () => {
      await usecase.execute(now);

      expect(db.markPaid).not.toHaveBeenCalled();
      expect(db.markPaymentFailed).not.toHaveBeenCalled();
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paid: 0, paymentFailed: 0, deferred: 1 });
    });

    it('logs the auction and the attempt at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      expect(error).toHaveBeenCalledWith(expect.stringContaining('attempt 3'));
    });
  });

  describe('when loading one auction throws', () => {
    beforeEach(() => {
      db.findPending.mockReset();
      db.findPending.mockResolvedValueOnce([auctionId, 'auction-2' as AuctionId]).mockResolvedValue([]);
      db.loadSettlement
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValueOnce(settlement({ auctionId: 'auction-2' as AuctionId }));
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('still settles the next auction', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paid: 1, paymentFailed: 0, deferred: 1 });
    });
  });

  describe('when the auction disappeared after the claim', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(null);
    });

    it('counts nothing', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ paid: 0, paymentFailed: 0, deferred: 0 });
    });
  });

  describe('when the first page is full', () => {
    beforeEach(() => {
      const fullPage = Array.from({ length: BATCH_SIZE }, (_, index) => `auction-${index}` as AuctionId);
      db.findPending.mockReset();
      db.findPending.mockResolvedValueOnce(fullPage).mockResolvedValue([]);
      db.claim.mockResolvedValue(false);
    });

    it('fetches the next page after the last auction id', async () => {
      await usecase.execute(now);

      expect(db.findPending).toHaveBeenNthCalledWith(2, staleBefore, `auction-${BATCH_SIZE - 1}`, BATCH_SIZE);
    });
  });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`
Expected: FAIL, cannot resolve `./settle-auctions.usecase`.

- [ ] **Step 3: Implement the usecase and module**

`src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts`:

```ts
import { Injectable, Logger } from '@nestjs/common';
import type { AuctionId } from '../../../common/ids';
import type { StripePaymentIntentId } from '../../../common/stripe-ids';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { proofDeadline } from '../../auction-window';
import { processInBatches } from '../../process-in-batches';
import { SettleAuctionsUsecaseDb, type Settlement, type WinningBid } from './settle-auctions.usecase.db';

export const SETTLEMENT_LEASE_MILLIS = 300_000;

export type SettleTotals = { paid: number; paymentFailed: number; deferred: number };

type Collection =
  | { outcome: 'paid'; paymentIntentId: StripePaymentIntentId }
  | { outcome: 'failed'; failedPaymentIntentId: StripePaymentIntentId | null };

type SettlementResult = 'paid' | 'payment_failed' | 'already_settled';

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class SettleAuctionsUsecase {
  private readonly logger = new Logger(SettleAuctionsUsecase.name);

  constructor(
    private readonly db: SettleAuctionsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly escrow: EscrowTransactionService,
  ) {}

  async execute(now: Date): Promise<SettleTotals> {
    const totals: SettleTotals = { paid: 0, paymentFailed: 0, deferred: 0 };
    const staleBefore = new Date(now.getTime() - SETTLEMENT_LEASE_MILLIS);

    await processInBatches<AuctionId, AuctionId>(
      (after, limit) => this.db.findPending(staleBefore, after, limit),
      (auctionId) => auctionId,
      async (page) => {
        for (const auctionId of page) {
          await this.settleOne(auctionId, now, staleBefore, totals);
        }
      },
    );

    return totals;
  }

  private async settleOne(auctionId: AuctionId, now: Date, staleBefore: Date, totals: SettleTotals): Promise<void> {
    let attempt = 0;

    try {
      const claimed = await this.db.claim(auctionId, now, staleBefore);

      if (!claimed) {
        return;
      }

      const settlement = await this.db.loadSettlement(auctionId);

      if (settlement === null) {
        return;
      }

      attempt = settlement.attempt;
      const result = await this.settle(settlement);

      if (result === 'paid') {
        totals.paid += 1;
      }

      if (result === 'payment_failed') {
        totals.paymentFailed += 1;
      }
    } catch (error) {
      totals.deferred += 1;
      this.logger.error(`Auction ${auctionId} settlement deferred (attempt ${attempt}): ${describeError(error)}`);
    }
  }

  private async settle(settlement: Settlement): Promise<SettlementResult> {
    const winner = settlement.winner;

    if (winner === null) {
      this.logger.error(`Auction ${settlement.auctionId} is awaiting payment but has no winning bid`);

      return this.fail(settlement, null);
    }

    const collection = await this.collect(settlement, winner);

    if (collection.outcome === 'failed') {
      return this.fail(settlement, collection.failedPaymentIntentId);
    }

    const moved = await this.db.markPaid({
      auctionId: settlement.auctionId,
      bidId: winner.bidId,
      paymentIntentId: collection.paymentIntentId,
      amountCents: winner.amountCents,
      proofDeadlineAt: proofDeadline(settlement.raceDate),
    });

    return this.reportMove(settlement, moved, 'paid');
  }

  private async collect(settlement: Settlement, winner: WinningBid): Promise<Collection> {
    const hold = settlement.hold;

    if (hold !== null) {
      const capture = await this.stripe.captureHold(hold.paymentIntentId, winner.amountCents);

      if (capture.outcome === 'captured') {
        return { outcome: 'paid', paymentIntentId: hold.paymentIntentId };
      }

      this.logger.warn(
        `Auction ${settlement.auctionId} hold ${hold.paymentIntentId} unavailable (${capture.reason}, capture before ${hold.captureBefore?.toISOString() ?? 'unknown'}), charging the saved card`,
      );
      await this.escrow.releaseHold({ bidId: winner.bidId, paymentIntentId: hold.paymentIntentId, amountCents: hold.amountCents });
    }

    return { outcome: 'failed', failedPaymentIntentId: null };
  }

  private async fail(settlement: Settlement, failedPaymentIntentId: StripePaymentIntentId | null): Promise<SettlementResult> {
    const winner = settlement.winner;
    const moved = await this.db.markPaymentFailed({
      auctionId: settlement.auctionId,
      failedCharge:
        winner === null || failedPaymentIntentId === null
          ? null
          : { bidId: winner.bidId, paymentIntentId: failedPaymentIntentId, amountCents: winner.amountCents },
    });

    return this.reportMove(settlement, moved, 'payment_failed');
  }

  private reportMove(settlement: Settlement, moved: boolean, result: SettlementResult): SettlementResult {
    if (!moved) {
      this.logger.warn(`Auction ${settlement.auctionId} was settled by another writer`);

      return 'already_settled';
    }

    return result;
  }
}
```

(The fresh-charge branch of `collect` is a stub returning `failed` here; Task 7 replaces it under test.)

`src/auctions/usecases/settle-auctions/settle-auctions.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { EscrowModule } from '../../../escrow/escrow.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

@Module({
  imports: [StripeModule, EscrowModule],
  providers: [SettleAuctionsUsecase, SettleAuctionsUsecaseDb],
  exports: [SettleAuctionsUsecase],
})
export class SettleAuctionsModule {}
```

- [ ] **Step 4: Run to verify the tests pass**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts && npm run lint && npm run lint:arch && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Stage**

```bash
git add src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts src/auctions/usecases/settle-auctions/settle-auctions.module.ts src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts
```

### Task 7: Settle usecase: expired hold, fresh charge, declines, stale holds, missing winner

**Files:**
- Modify: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts`
- Test: `src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`

**Interfaces:**
- Consumes: `CardCharge`, `ChargeSavedCardInput` (Task 2).
- Produces: no new exports.

- [ ] **Step 1: Write the failing tests**

Append inside `describe('SettleAuctionsUsecase')`:

```ts
  describe('when the winner hold is no longer capturable', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement());
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      escrow.releaseHold.mockResolvedValue(undefined);
      stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
    });

    it('releases the old hold before charging', async () => {
      await usecase.execute(now);

      expect(escrow.releaseHold).toHaveBeenCalledWith({ bidId, paymentIntentId: holdPi, amountCents: 5_000 });
      expect(escrow.releaseHold.mock.invocationCallOrder[0]).toBeLessThan(
        stripe.chargeSavedCard.mock.invocationCallOrder[0],
      );
    });

    it('charges the saved card for the winning amount', async () => {
      await usecase.execute(now);

      expect(stripe.chargeSavedCard).toHaveBeenCalledWith({
        customerId: 'cus_1',
        paymentMethodId: 'pm_1',
        amountCents: 5_000,
        auctionId,
        bidId,
        bidderId: 'bidder-1',
      });
    });

    it('marks the auction paid with the new intent', async () => {
      await usecase.execute(now);

      expect(db.markPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
    });

    it('logs the unavailable hold as a warning', async () => {
      await usecase.execute(now);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('charge_expired_for_capture'));
    });

    describe('when the release fails', () => {
      beforeEach(() => {
        escrow.releaseHold.mockRejectedValue(new StripeUnavailableError());
      });

      it('does not charge the card', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });

      it('counts it deferred', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({ paid: 0, paymentFailed: 0, deferred: 1 });
      });
    });
  });

  describe('when the winner has no hold', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null }));
    });

    describe('when the charge succeeds', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      });

      it('skips capture and release', async () => {
        await usecase.execute(now);

        expect(stripe.captureHold).not.toHaveBeenCalled();
        expect(escrow.releaseHold).not.toHaveBeenCalled();
      });

      it('counts it paid', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({ paid: 1, paymentFailed: 0, deferred: 0 });
      });
    });

    describe('when the card is declined with an intent', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({
          outcome: 'declined',
          paymentIntentId: chargePi,
          reason: 'insufficient_funds',
        });
      });

      it('marks payment failed with the declined intent', async () => {
        await usecase.execute(now);

        expect(db.markPaymentFailed).toHaveBeenCalledWith({
          auctionId,
          failedCharge: { bidId, paymentIntentId: chargePi, amountCents: 5_000 },
        });
      });

      it('logs the decline code as a warning', async () => {
        await usecase.execute(now);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('insufficient_funds'));
      });

      it('counts it failed', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({ paid: 0, paymentFailed: 1, deferred: 0 });
      });
    });

    describe('when the card is declined without an intent', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({
          outcome: 'declined',
          paymentIntentId: null,
          reason: 'authentication_required',
        });
      });

      it('marks payment failed without an escrow row', async () => {
        await usecase.execute(now);

        expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedCharge: null });
      });
    });

    describe('when the payment method is unusable', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'payment_method_unusable', reason: 'resource_missing' });
      });

      it('marks payment failed without an escrow row', async () => {
        await usecase.execute(now);

        expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedCharge: null });
      });
    });

    describe('when the bidder has no saved card', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null }));
      });

      it('does not call stripe', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });

      it('marks payment failed', async () => {
        await usecase.execute(now);

        expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedCharge: null });
      });
    });
  });

  describe('when a lost bid still holds an authorization', () => {
    const staleHold = { bidId: 'bid-2' as BidId, paymentIntentId: stripePaymentIntentId('pi_lost'), amountCents: cents(4_000) };

    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ staleHolds: [staleHold] }));
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('releases it', async () => {
      await usecase.execute(now);

      expect(escrow.releaseHold).toHaveBeenCalledWith(staleHold);
    });

    describe('when the release fails', () => {
      beforeEach(() => {
        escrow.releaseHold.mockRejectedValue(new StripeUnavailableError());
      });

      it('still settles the winner', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({ paid: 1, paymentFailed: 0, deferred: 0 });
      });

      it('logs the stale intent at error level', async () => {
        await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('pi_lost'));
      });
    });
  });

  describe('when no bid won', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ winner: null, card: null, hold: null }));
    });

    it('marks payment failed without an escrow row', async () => {
      await usecase.execute(now);

      expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedCharge: null });
    });

    it('logs the anomaly at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('no winning bid'));
    });
  });
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts`
Expected: FAIL on the new fresh-charge, stale-hold and logging cases (the stub returns `failed`).

- [ ] **Step 3: Implement**

In `settle-auctions.usecase.ts`:

1. Extend the db import with `type StaleHold`.
2. In `settle`, release stale holds first:

```ts
  private async settle(settlement: Settlement): Promise<SettlementResult> {
    await this.releaseStaleHolds(settlement);
    const winner = settlement.winner;
    // ...rest unchanged
```

3. Replace the final `return { outcome: 'failed', failedPaymentIntentId: null };` of `collect` with `return this.chargeSavedCard(settlement, winner);` and add:

```ts
  private async chargeSavedCard(settlement: Settlement, winner: WinningBid): Promise<Collection> {
    if (settlement.card === null) {
      this.logger.warn(`Auction ${settlement.auctionId} bid ${winner.bidId} has no saved card to charge`);

      return { outcome: 'failed', failedPaymentIntentId: null };
    }

    const charge = await this.stripe.chargeSavedCard({
      customerId: settlement.card.customerId,
      paymentMethodId: settlement.card.paymentMethodId,
      amountCents: winner.amountCents,
      auctionId: settlement.auctionId,
      bidId: winner.bidId,
      bidderId: winner.bidderId,
    });

    if (charge.outcome === 'charged') {
      return { outcome: 'paid', paymentIntentId: charge.paymentIntentId };
    }

    const failedPaymentIntentId = charge.outcome === 'declined' ? charge.paymentIntentId : null;

    this.logger.warn(
      `Auction ${settlement.auctionId} payment failed for bid ${winner.bidId} (${charge.outcome}: ${charge.reason}, intent ${failedPaymentIntentId ?? 'none'})`,
    );

    return { outcome: 'failed', failedPaymentIntentId };
  }

  private async releaseStaleHolds(settlement: Settlement): Promise<void> {
    for (const staleHold of settlement.staleHolds) {
      await this.escrow.releaseHold(staleHold).catch((error: unknown) => {
        this.logStaleRelease(settlement.auctionId, staleHold, error);
      });
    }
  }

  private logStaleRelease(auctionId: AuctionId, staleHold: StaleHold, error: unknown): void {
    this.logger.error(
      `Auction ${auctionId} lost bid ${staleHold.bidId} hold ${staleHold.paymentIntentId} release failed: ${describeError(error)}`,
    );
  }
```

- [ ] **Step 4: Run to verify the tests pass**

Run: `npx vitest run src/auctions/usecases/settle-auctions/ && npm run lint && npm run lint:arch && npm run typecheck && npm test`
Expected: PASS.

- [ ] **Step 5: Stage and stop**

```bash
git add src/auctions/usecases/settle-auctions/settle-auctions.usecase.ts src/auctions/usecases/settle-auctions/settle-auctions.usecase.spec.ts
```

PR C is ready for `/crit`. Commit message after approval: `feat(auctions): add settle usecase for closed auctions`.

---

## PR D: wiring

### Task 8: Close ends in `PAYMENT_PENDING`

**Files:**
- Modify: `src/auctions/usecases/close-auctions/close-auctions.usecase.db.ts`
- Modify: `src/auctions/usecases/close-auctions/close-auctions.usecase.ts`
- Test: `close-auctions.usecase.db.spec.ts`, `close-auctions.usecase.spec.ts`, `src/bids/usecases/place-bid/place-bid.usecase.int.spec.ts`

**Interfaces:**
- Produces: `DueToClose = { auctionId: AuctionId }`; `closeAuction(auctionId: AuctionId, now: Date): Promise<CloseResult>`.

- [ ] **Step 1: Update the tests first**

`close-auctions.usecase.db.spec.ts`:
- Remove `proofDeadlineAt`; every `db.closeAuction(auctionId, now, proofDeadlineAt)` becomes `db.closeAuction(auctionId, now)`.
- `findDue` expectation: `select: { id: true }` and mock `[{ id: 'auction-1' }]`; any expectation of the mapped result becomes `[{ auctionId: 'auction-1' }]`.
- Replace the `'awaits proof with the deadline'` test with:

```ts
      it('awaits payment without a proof deadline', async () => {
        await db.closeAuction(auctionId, now);

        expect(tx.auction.update).toHaveBeenCalledWith({
          where: { id: auctionId },
          data: { outcome: 'PAYMENT_PENDING' },
        });
      });
```

`close-auctions.usecase.spec.ts`:
- Remove `raceDate`; `due()` returns `{ auctionId: auctionId as AuctionId }`.
- Replace `'passes now and the proof deadline 48 hours after the race'` with:

```ts
    it('passes now', async () => {
      await usecase.execute(now);

      expect(db.closeAuction).toHaveBeenCalledWith('auction-1', now);
    });
```

`place-bid.usecase.int.spec.ts` (bid vs close race, around lines 360-375): call `closeDb.closeAuction(auctionId, closeAt)` and expect `auction.outcome` to be `'PAYMENT_PENDING'`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/auctions/usecases/close-auctions/`
Expected: FAIL (old signature, old outcome).

- [ ] **Step 3: Implement**

`close-auctions.usecase.db.ts`: `export type DueToClose = { auctionId: AuctionId };`; `findDue` selects `{ id: true }` and maps `auction.id as AuctionId` to `{ auctionId }`; `closeAuction(auctionId: AuctionId, now: Date)`; in the won branch:

```ts
      await tx.auction.update({ where: { id: auctionId }, data: { outcome: 'PAYMENT_PENDING' } });
```

`close-auctions.usecase.ts`: drop the `proofDeadline` import; `this.db.closeAuction(due.auctionId, now)`.

- [ ] **Step 4: Run to verify the tests pass**

Run: `npx vitest run src/auctions/ && npm run typecheck && npm run test:integration -- src/bids/usecases/place-bid/place-bid.usecase.int.spec.ts`
Expected: PASS.

- [ ] **Step 5: Stage**

```bash
git add src/auctions/usecases/close-auctions src/bids/usecases/place-bid/place-bid.usecase.int.spec.ts
```

### Task 9: Tick runs settle after close; counters and log line

**Files:**
- Modify: `src/auctions/auction.service.ts`, `src/auctions/auctions.module.ts`, `src/auctions/auction-scheduler.task.ts`
- Test: `src/auctions/auction.service.spec.ts`, `src/auctions/auction-scheduler.task.spec.ts`

**Interfaces:**
- Consumes: `SettleAuctionsUsecase.execute(now): Promise<SettleTotals>`, `SettleAuctionsModule`.
- Produces:

```ts
export type LifecycleTickResult = {
  materialized: number;
  opened: number;
  closedWithWinner: number;
  closedNoSale: number;
  paid: number;
  paymentFailed: number;
  settlementDeferred: number;
};
```

- [ ] **Step 1: Update the service spec**

In `auction.service.spec.ts`: add `let settle: DeepMockProxy<SettleAuctionsUsecase>;`, create it with `mockDeep`, provide `{ provide: SettleAuctionsUsecase, useValue: settle }`, and in the `runLifecycleTick` `beforeEach` add `settle.execute.mockResolvedValue({ paid: 1, paymentFailed: 1, deferred: 1 });`. Change the aggregate expectation to:

```ts
        expect(result).toEqual({
          materialized: 9,
          opened: 9,
          closedWithWinner: 1,
          closedNoSale: 2,
          paid: 1,
          paymentFailed: 1,
          settlementDeferred: 1,
        });
```

Add `expect(settle.execute).toHaveBeenCalledWith(now);` to `'passes the same now to each phase'`, and:

```ts
      it('runs settle after close', async () => {
        await service.runLifecycleTick(now);

        expect(close.execute.mock.invocationCallOrder[0]).toBeLessThan(settle.execute.mock.invocationCallOrder[0]);
      });
```

and two new branches:

```ts
    describe('when the close phase rejects', () => {
      // existing beforeEach rejects close
      it('still settles', async () => {
        await service.runLifecycleTick(now);

        expect(settle.execute).toHaveBeenCalledWith(now);
      });
    });

    describe('when the settle phase rejects', () => {
      beforeEach(() => {
        settle.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero settlements and keeps the close counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ closedWithWinner: 1, paid: 0, paymentFailed: 0, settlementDeferred: 0 });
      });

      it('logs the failure', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('settle'));
      });
    });
```

(The first block's `it` goes into the existing `describe('when the close phase rejects')`, not a duplicate describe.)

In `auction-scheduler.task.spec.ts`: extend `emptyResult` with `paid: 0, paymentFailed: 0, settlementDeferred: 0`, and in the test that asserts the log line, add a case:

```ts
  describe('when only a settlement was deferred', () => {
    beforeEach(() => {
      auctions.runLifecycleTick.mockResolvedValue({ ...emptyResult, settlementDeferred: 1 });
    });

    it('logs the counters including settlement', async () => {
      await task.tick();

      expect(log).toHaveBeenCalledWith(expect.stringContaining('settlementDeferred=1'));
    });
  });
```

(Use the spec's existing names for the service mock, the task and the `log` spy; add a `Logger.prototype.log` spy in that describe's `beforeEach` if the file has none.)

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run src/auctions/auction.service.spec.ts src/auctions/auction-scheduler.task.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

`auction.service.ts`:

```ts
import { SettleAuctionsUsecase, type SettleTotals } from './usecases/settle-auctions/settle-auctions.usecase';
import type { CloseTotals } from './usecases/close-auctions/close-auctions.usecase';

export type LifecycleTickResult = {
  materialized: number;
  opened: number;
  closedWithWinner: number;
  closedNoSale: number;
  paid: number;
  paymentFailed: number;
  settlementDeferred: number;
};

const NO_CLOSES: CloseTotals = { won: 0, noSale: 0 };
const NO_SETTLEMENTS: SettleTotals = { paid: 0, paymentFailed: 0, deferred: 0 };
```

Constructor gains `private readonly settleAuctions: SettleAuctionsUsecase`. `runLifecycleTick`:

```ts
  async runLifecycleTick(now: Date): Promise<LifecycleTickResult> {
    const [creation, ending] = await Promise.all([this.materializeThenOpen(now), this.closeThenSettle(now)]);

    return {
      materialized: creation.materialized,
      opened: creation.opened,
      closedWithWinner: ending.closed.won,
      closedNoSale: ending.closed.noSale,
      paid: ending.settled.paid,
      paymentFailed: ending.settled.paymentFailed,
      settlementDeferred: ending.settled.deferred,
    };
  }

  private async closeThenSettle(now: Date): Promise<{ closed: CloseTotals; settled: SettleTotals }> {
    const closed = await this.guarded('close', () => this.closeAuctions.execute(now), NO_CLOSES);
    const settled = await this.guarded('settle', () => this.settleAuctions.execute(now), NO_SETTLEMENTS);

    return { closed, settled };
  }
```

`auctions.module.ts`: add `SettleAuctionsModule` to `imports`.

`auction-scheduler.task.ts` log line:

```ts
        this.logger.log(
          `Auction tick: materialized=${result.materialized} opened=${result.opened} closedWithWinner=${result.closedWithWinner} closedNoSale=${result.closedNoSale} paid=${result.paid} paymentFailed=${result.paymentFailed} settlementDeferred=${result.settlementDeferred}`,
        );
```

- [ ] **Step 4: Run to verify the tests pass**

Run: `npm run lint && npm run lint:arch && npm run typecheck && npm test`
Expected: PASS. Also boot the app once (`npm run build && node dist/main.js` with a valid `.env`, then Ctrl-C) to confirm DI resolves `SettleAuctionsUsecase` (StripeModule + EscrowModule imported by `SettleAuctionsModule`).

- [ ] **Step 5: Stage**

```bash
git add src/auctions/auction.service.ts src/auctions/auction.service.spec.ts src/auctions/auctions.module.ts src/auctions/auction-scheduler.task.ts src/auctions/auction-scheduler.task.spec.ts
```

### Task 10: Close -> settle against Postgres, README, data model note

**Files:**
- Create: `src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts`
- Modify: `README.md`, `docs/specs/2026-09-28-core-data-model-design.md`

**Interfaces:**
- Consumes: `CloseAuctionsUsecaseDb`, `CloseAuctionsUsecase`, `SettleAuctionsUsecase`, `SettleAuctionsUsecaseDb`, real `EscrowTransactionService` + `EscrowTransactionDb`, a `mockDeep<StripeGateway>()`.

- [ ] **Step 1: Write the integration spec**

```ts
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { EscrowTransactionDb } from '../../../escrow/escrow-transaction.db';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { StripeGateway } from '../../../stripe/stripe-gateway';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { CloseAuctionsUsecase } from '../close-auctions/close-auctions.usecase';
import { CloseAuctionsUsecaseDb } from '../close-auctions/close-auctions.usecase.db';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

async function runTick(close: CloseAuctionsUsecase, settle: SettleAuctionsUsecase): Promise<void> {
  const now = new Date();

  await close.execute(now);
  await settle.execute(now);
}

describe.skipIf(!reachable)('close then settle (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let stripe: DeepMockProxy<StripeGateway>;
  let close: CloseAuctionsUsecase;
  let settle: SettleAuctionsUsecase;
  let auctionId: string;
  let holdPi: string;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    stripe = mockDeep<StripeGateway>();
    close = new CloseAuctionsUsecase(new CloseAuctionsUsecaseDb(prisma));
    settle = new SettleAuctionsUsecase(
      new SettleAuctionsUsecaseDb(prisma),
      stripe,
      new EscrowTransactionService(new EscrowTransactionDb(prisma), stripe),
    );
    const auction = await createAuction(prisma, { closeAt: new Date(Date.now() - 1_000) });
    const bidder = await createBidder(prisma, { stripeCustomerId: `cus_${auction.id}`, defaultPaymentMethodId: 'pm_1' });
    const bid = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 5_000, status: 'LEADING' },
    });
    await prisma.auction.update({ where: { id: auction.id }, data: { currentLeadingBidId: bid.id } });
    holdPi = `pi_${auction.id}`;
    await prisma.escrowTransaction.create({
      data: { bidId: bid.id, stripePaymentIntentId: holdPi, type: 'AUTHORIZED', amountCents: 5_000 },
    });
    auctionId = auction.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the hold captures', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('ends awaiting proof with a CAPTURED row on the hold', async () => {
      await runTick(close, settle);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.findMany({ where: { stripePaymentIntentId: holdPi, type: 'CAPTURED' } });

      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(auction.proofDeadlineAt).not.toBeNull();
      expect(captured).toHaveLength(1);
    });
  });

  describe('when the hold expired and the fresh charge is declined', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.cancelHold.mockResolvedValue(undefined);
      stripe.chargeSavedCard.mockImplementation(async () => ({
        outcome: 'declined',
        paymentIntentId: stripePaymentIntentId(`pi_new_${auctionId}`),
        reason: 'insufficient_funds',
      }));
    });

    it('ends PAYMENT_FAILED with VOIDED and FAILED rows', async () => {
      await runTick(close, settle);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const types = (await prisma.escrowTransaction.findMany({ where: { bid: { auctionId } } })).map((row) => row.type);

      expect(auction.outcome).toBe('PAYMENT_FAILED');
      expect(types.sort()).toEqual(['AUTHORIZED', 'FAILED', 'VOIDED']);
    });
  });

  describe('when stripe is down for one tick', () => {
    beforeEach(() => {
      stripe.captureHold.mockRejectedValueOnce(new Error('network')).mockResolvedValue({ outcome: 'captured' });
    });

    it('stays pending under a lease and settles once the lease lapses', async () => {
      await runTick(close, settle);

      const pending = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(pending.outcome).toBe('PAYMENT_PENDING');
      expect(pending.settlementAttempts).toBe(1);

      await prisma.auction.update({
        where: { id: auctionId },
        data: { settlementClaimedAt: new Date(Date.now() - 600_000) },
      });
      await runTick(close, settle);

      const settled = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(settled.outcome).toBe('AWAITING_PROOF');
      expect(settled.settlementAttempts).toBe(2);
    });
  });
});
```

Note: other auctions in the same throwaway database may be due to close in a later test; assertions only read this test's auction, so that is fine.

- [ ] **Step 2: Run it**

Run: `npm run test:integration -- src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts`
Expected: PASS.

- [ ] **Step 3: Docs**

`README.md`, "Auction scheduling (HYR-8)" section: replace the closing sentence about `AWAITING_PROOF` with:

```md
Closing marks the leading bid `WON` (others `LOST`) and sets `outcome PAYMENT_PENDING`, or sets `outcome NO_SALE` when there is no leading bid. In the same tick a settlement step (HYR-12) collects the winning bid: it captures the bid-time hold, or, if the hold is no longer capturable, releases it and charges the saved card off-session. Success writes a `CAPTURED` escrow row and moves the auction to `AWAITING_PROOF` with `proofDeadlineAt` = race start + 48 h. A decline, unusable or missing card moves it to `PAYMENT_FAILED` (terminal; no runner-up). Transient Stripe or database errors leave it `PAYMENT_PENDING` under a 5-minute lease (`settlement_claimed_at`, `settlement_attempts`) and it is retried after the lease lapses. Losing bids whose hold was never released are released at the same time.

Monitoring (HYR-25): alert on `PAYMENT_PENDING` auctions closed more than 1 h ago, on `settlement_attempts >= 3`, and on `Auction <id> settlement deferred` error logs. The tick log line includes `paid`, `paymentFailed` and `settlementDeferred`.
```

`docs/specs/2026-09-28-core-data-model-design.md` section 5.5 outcome list: add `PAYMENT_PENDING` and `PAYMENT_FAILED` next to `NO_SALE`, with "(HYR-12)".

- [ ] **Step 4: Full verify and stop**

Run: `npm run verify:fast && npm run test:integration`
Expected: PASS.

```bash
git add src/auctions/usecases/settle-auctions/close-then-settle.int.spec.ts README.md docs/specs/2026-09-28-core-data-model-design.md
```

PR D is ready for `/crit`. Commit messages after approval: `feat(auctions): settle closed auctions in the lifecycle tick`, `docs(auctions): document settlement and monitoring hooks`.

---

## Self-review notes

- Spec coverage: S1 (Tasks 3, 6, 8, 9), S2 (Tasks 1, 7), S3 (Task 7), S4 (Tasks 2, 6), S5 (Tasks 4, 5, 7), S6 (Tasks 4, 5, 6, 10), S7 (no task, by decision), S8 (Task 7), S11 (Tasks 6, 8), S12 (Task 7), S13 (Task 9), S14 (Task 2), logging and HYR-25 hooks (Tasks 6, 7, 9, 10).
- Types: `SettleTotals`, `Settlement`, `StaleHold`, `PaidSettlement`, `FailedSettlement`, `HoldCapture`, `CardCharge`, `ChargeSavedCardInput`, `LifecycleTickResult` names match across tasks. `failedCharge` uses the `StaleHold` shape.
- Follow-ups (own tickets, spec section 9): runner-up fallback, notifications, SCA recovery, soft-decline retries, HYR-25 alerts, charge reconciliation / `payment_intent.*` webhooks, HYR-14 transfer, `hasActiveAuthorization` cleanup.
