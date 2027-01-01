import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId as toAuctionId, bidderId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { RecoveryIntent, RecoveryIntentStatus } from '../../../stripe/stripe-gateway';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { proofDeadline } from '../../auction-window';
import { RunnerUpFallback, type FallbackResult } from '../settle-auctions/runner-up-fallback';
import { SettleAuctionsUsecaseDb } from '../settle-auctions/settle-auctions.usecase.db';
import { SettlementNotifier } from '../settle-auctions/settlement-notifier';
import { ResolvePaymentActionsUsecase } from './resolve-payment-actions.usecase';
import { ResolvePaymentActionsUsecaseDb, type AwaitingPayment } from './resolve-payment-actions.usecase.db';

const now = new Date('2026-11-10T06:00:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const auctionId = toAuctionId('auction-1');
const bidId = toBidId('bid-1');
const paymentIntentId = stripePaymentIntentId('pi_1');
const bid = { bidId, bidderId: bidderId('bidder-1'), amountCents: cents(5_000) };
const beforeDeadline = new Date('2026-11-10T12:00:00Z');
const afterDeadline = new Date('2026-11-10T05:00:00Z');

function awaitingWith(deadlineAt: Date): AwaitingPayment {
  return { auctionId, raceDate, deadlineAt, paymentIntentId, bid };
}

function intentWith(status: RecoveryIntentStatus): RecoveryIntent {
  return { id: paymentIntentId, status, clientSecret: 'secret', paymentMethodId: null };
}

describe('ResolvePaymentActionsUsecase', () => {
  let db: DeepMockProxy<ResolvePaymentActionsUsecaseDb>;
  let settleDb: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let fallback: DeepMockProxy<RunnerUpFallback>;
  let notifier: DeepMockProxy<SettlementNotifier>;
  let error: MockInstance;
  let usecase: ResolvePaymentActionsUsecase;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<ResolvePaymentActionsUsecaseDb>();
    settleDb = mockDeep<SettleAuctionsUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    fallback = mockDeep<RunnerUpFallback>();
    notifier = mockDeep<SettlementNotifier>();
    db.findAwaiting.mockResolvedValueOnce([auctionId]).mockResolvedValue([]);
    settleDb.markPaid.mockResolvedValue(true);
    stripe.cancelHold.mockResolvedValue(undefined);
    notifier.notify.mockResolvedValue(undefined);
    usecase = new ResolvePaymentActionsUsecase(db, settleDb, stripe, fallback, notifier);
  });

  afterEach(() => {
    error.mockRestore();
  });

  describe('when the intent succeeded', () => {
    beforeEach(() => {
      db.loadAwaiting.mockResolvedValue(awaitingWith(beforeDeadline));
      stripe.retrieveRecoveryIntent.mockResolvedValue(intentWith('succeeded'));
    });

    it('marks the auction paid with the proof deadline', async () => {
      await usecase.execute(now);

      expect(settleDb.markPaid).toHaveBeenCalledWith({
        auctionId,
        bidId,
        paymentIntentId,
        amountCents: bid.amountCents,
        proofDeadlineAt: proofDeadline(raceDate),
      });
    });

    it('notifies paid and counts a recovery', async () => {
      const totals = await usecase.execute(now);

      expect(notifier.notify).toHaveBeenCalledWith(auctionId, bidId, 'paid');
      expect(totals).toEqual({ recovered: 1, expired: 0, handedOver: 0, deferred: 0 });
    });

    describe('when markPaid lost the compare-and-set', () => {
      beforeEach(() => {
        settleDb.markPaid.mockResolvedValue(false);
      });

      it('logs an error and does not notify', async () => {
        const totals = await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining(auctionId));
        expect(notifier.notify).not.toHaveBeenCalled();
        expect(totals.recovered).toBe(0);
      });
    });
  });

  describe('when the intent is processing', () => {
    beforeEach(() => {
      db.loadAwaiting.mockResolvedValue(awaitingWith(afterDeadline));
      stripe.retrieveRecoveryIntent.mockResolvedValue(intentWith('processing'));
    });

    it('does nothing, even past the deadline', async () => {
      const totals = await usecase.execute(now);

      expect(totals).toEqual({ recovered: 0, expired: 0, handedOver: 0, deferred: 0 });
      expect(stripe.cancelHold).not.toHaveBeenCalled();
      expect(fallback.fallBackFrom).not.toHaveBeenCalled();
    });
  });

  describe('when the intent is confirmable and before the deadline', () => {
    beforeEach(() => {
      db.loadAwaiting.mockResolvedValue(awaitingWith(beforeDeadline));
      stripe.retrieveRecoveryIntent.mockResolvedValue(intentWith('confirmable'));
    });

    it('does nothing', async () => {
      const totals = await usecase.execute(now);

      expect(totals).toEqual({ recovered: 0, expired: 0, handedOver: 0, deferred: 0 });
      expect(stripe.cancelHold).not.toHaveBeenCalled();
      expect(settleDb.markPaid).not.toHaveBeenCalled();
    });
  });

  describe('when the intent is confirmable and past the deadline', () => {
    beforeEach(() => {
      db.loadAwaiting.mockResolvedValue(awaitingWith(afterDeadline));
      stripe.retrieveRecoveryIntent.mockResolvedValue(intentWith('confirmable'));
      fallback.fallBackFrom.mockResolvedValue('handed_over');
    });

    it('cancels the intent then falls back with the failed charge', async () => {
      await usecase.execute(now);

      expect(stripe.cancelHold).toHaveBeenCalledWith(paymentIntentId);
      expect(fallback.fallBackFrom).toHaveBeenCalledWith({
        settlement: { auctionId, raceDate },
        failedBid: bid,
        failedCharge: { bidId, paymentIntentId, amountCents: bid.amountCents },
      });
      expect(stripe.cancelHold.mock.invocationCallOrder[0]).toBeLessThan(
        fallback.fallBackFrom.mock.invocationCallOrder[0],
      );
    });

    it('charges no strike for the abandoned action', async () => {
      await usecase.execute(now);

      expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
    });

    describe.each<[FallbackResult, Record<string, number>]>([
      ['handed_over', { recovered: 0, expired: 0, handedOver: 1, deferred: 0 }],
      ['exhausted', { recovered: 0, expired: 1, handedOver: 0, deferred: 0 }],
      ['lost_race', { recovered: 0, expired: 0, handedOver: 0, deferred: 0 }],
      ['deferred', { recovered: 0, expired: 0, handedOver: 0, deferred: 1 }],
    ])('when the fallback returns %s', (result, expected) => {
      beforeEach(() => {
        fallback.fallBackFrom.mockResolvedValue(result);
      });

      it('counts it', async () => {
        await expect(usecase.execute(now)).resolves.toEqual(expected);
      });
    });

    describe('when cancel throws and a second retrieve says succeeded', () => {
      beforeEach(() => {
        stripe.cancelHold.mockRejectedValue(new Error('payment_intent_unexpected_state'));
        stripe.retrieveRecoveryIntent
          .mockResolvedValueOnce(intentWith('confirmable'))
          .mockResolvedValueOnce(intentWith('succeeded'));
      });

      it('marks the auction paid instead of falling back', async () => {
        const totals = await usecase.execute(now);

        expect(settleDb.markPaid).toHaveBeenCalledOnce();
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
        expect(totals.recovered).toBe(1);
      });
    });

    describe('when cancel throws and the intent is still not succeeded', () => {
      beforeEach(() => {
        stripe.cancelHold.mockRejectedValue(new Error('network'));
        stripe.retrieveRecoveryIntent.mockResolvedValue(intentWith('confirmable'));
      });

      it('defers without falling back', async () => {
        const totals = await usecase.execute(now);

        expect(totals.deferred).toBe(1);
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });
    });
  });

  describe('when the intent is already canceled before the deadline', () => {
    beforeEach(() => {
      db.loadAwaiting.mockResolvedValue(awaitingWith(beforeDeadline));
      stripe.retrieveRecoveryIntent.mockResolvedValue(intentWith('canceled'));
      fallback.fallBackFrom.mockResolvedValue('exhausted');
    });

    it('expires immediately without canceling again', async () => {
      const totals = await usecase.execute(now);

      expect(stripe.cancelHold).not.toHaveBeenCalled();
      expect(fallback.fallBackFrom).toHaveBeenCalledOnce();
      expect(totals.expired).toBe(1);
    });
  });

  describe('when stripe throws', () => {
    beforeEach(() => {
      db.loadAwaiting.mockResolvedValue(awaitingWith(afterDeadline));
      stripe.retrieveRecoveryIntent.mockRejectedValue(new Error('stripe down'));
    });

    it('defers the auction and writes nothing', async () => {
      const totals = await usecase.execute(now);

      expect(totals.deferred).toBe(1);
      expect(error).toHaveBeenCalledWith(expect.stringContaining('stripe down'));
      expect(settleDb.markPaid).not.toHaveBeenCalled();
      expect(fallback.fallBackFrom).not.toHaveBeenCalled();
    });
  });

  describe('when the waiting state cannot be loaded', () => {
    beforeEach(() => {
      db.loadAwaiting.mockResolvedValue(null);
    });

    it('logs an error with the auction id and counts it deferred', async () => {
      const totals = await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining(auctionId));
      expect(totals).toEqual({ recovered: 0, expired: 0, handedOver: 0, deferred: 1 });
    });

    it('does not call stripe', async () => {
      await usecase.execute(now);

      expect(stripe.retrieveRecoveryIntent).not.toHaveBeenCalled();
    });
  });

  describe('when there are more auctions than one page', () => {
    beforeEach(() => {
      const page = Array.from({ length: 100 }, (_, index) => toAuctionId(`auction-${index}`));

      db.findAwaiting.mockReset();
      db.findAwaiting.mockResolvedValueOnce(page).mockResolvedValueOnce([toAuctionId('auction-z')]);
      db.loadAwaiting.mockResolvedValue(null);
    });

    it('fetches the next page after the last id', async () => {
      await usecase.execute(now);

      expect(db.findAwaiting).toHaveBeenNthCalledWith(2, 'auction-99', 100);
      expect(db.loadAwaiting).toHaveBeenCalledTimes(101);
    });
  });
});
