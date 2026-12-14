import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { IntentSnapshot, StripeGateway } from '../../../stripe/stripe-gateway';
import type { IntentReconciler } from './reconcile-intent';
import { ReconcilePaymentsUsecase } from './reconcile-payments.usecase';

const now = new Date('2026-11-09T06:00:00Z');

function intent(id: string): IntentSnapshot {
  return {
    id: stripePaymentIntentId(id),
    status: 'succeeded',
    amountCents: cents(5_000),
    refundedCents: cents(0),
    disputed: false,
    dispute: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    origin: { kind: 'unknown' },
  };
}

describe('ReconcilePaymentsUsecase', () => {
  const first = intent('pi_1');
  const second = intent('pi_2');
  const third = intent('pi_3');
  let stripe: DeepMockProxy<StripeGateway>;
  let reconciler: DeepMockProxy<IntentReconciler>;
  let usecase: ReconcilePaymentsUsecase;

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    stripe = mockDeep<StripeGateway>();
    reconciler = mockDeep<IntentReconciler>();
    usecase = new ReconcilePaymentsUsecase(stripe, reconciler);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('execute', () => {
    describe('when scanning', () => {
      beforeEach(async () => {
        stripe.listIntents.mockResolvedValue({ intents: [], nextCursor: null });

        await usecase.execute(now);
      });

      it('starts eight days ago', () => {
        expect(stripe.listIntents).toHaveBeenCalledWith(
          expect.objectContaining({ createdAfter: new Date('2026-11-01T06:00:00Z') }),
        );
      });

      it('skips intents younger than fifteen minutes', () => {
        expect(stripe.listIntents).toHaveBeenCalledWith(
          expect.objectContaining({ createdBefore: new Date('2026-11-09T05:45:00Z') }),
        );
      });

      it('starts from the first page', () => {
        expect(stripe.listIntents).toHaveBeenCalledWith(expect.objectContaining({ after: null }));
      });
    });

    describe('when there are two pages and one intent fails', () => {
      beforeEach(() => {
        stripe.listIntents
          .mockResolvedValueOnce({ intents: [first, second], nextCursor: second.id })
          .mockResolvedValueOnce({ intents: [third], nextCursor: null });
        reconciler.reconcile
          .mockRejectedValueOnce(new Error('boom'))
          .mockResolvedValueOnce('released')
          .mockResolvedValueOnce('flagged');
      });

      it('processes the rest and counts everything', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          scanned: 3,
          canceled: 0,
          released: 1,
          voided: 0,
          flagged: 1,
          failed: 1,
        });
      });

      it('follows the cursor', async () => {
        await usecase.execute(now);

        expect(stripe.listIntents).toHaveBeenNthCalledWith(2, expect.objectContaining({ after: second.id }));
      });
    });

    describe('when listing fails on the second page', () => {
      let error: MockInstance;

      beforeEach(() => {
        error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
        stripe.listIntents
          .mockResolvedValueOnce({ intents: [first], nextCursor: first.id })
          .mockRejectedValueOnce(new Error('stripe_down'));
        reconciler.reconcile.mockResolvedValue('canceled');
      });

      it('rethrows', async () => {
        await expect(usecase.execute(now)).rejects.toThrow('stripe_down');
      });

      it('logs the totals of the earlier pages', async () => {
        await usecase.execute(now).catch(() => undefined);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('"scanned":1,"canceled":1'));
      });
    });

    describe('when an intent needs nothing', () => {
      beforeEach(() => {
        stripe.listIntents.mockResolvedValue({ intents: [first], nextCursor: null });
        reconciler.reconcile.mockResolvedValue('none');
      });

      it('counts it as scanned only', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          scanned: 1,
          canceled: 0,
          released: 0,
          voided: 0,
          flagged: 0,
          failed: 0,
        });
      });
    });
  });

  describe('executeFor', () => {
    beforeEach(() => {
      stripe.retrieveIntent.mockResolvedValue(first);
      reconciler.reconcile.mockResolvedValue('voided');
    });

    it('reconciles the live intent', async () => {
      await expect(usecase.executeFor(first.id)).resolves.toBe('voided');
      expect(reconciler.reconcile).toHaveBeenCalledWith(first);
    });
  });
});
