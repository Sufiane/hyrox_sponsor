import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import { auctionId as toAuctionId, bidderId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { MAX_PAYER_ATTEMPTS, RunnerUpFallback } from './runner-up-fallback';
import type { FallbackCandidate, Settlement } from './settle-auctions.usecase.db';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

const now = new Date('2026-11-09T06:00:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const auctionId = toAuctionId('auction-1');
const failedBidId = toBidId('bid-1');
const nextBidId = toBidId('bid-2');
const failedBid = { bidId: failedBidId, bidderId: bidderId('bidder-1'), amountCents: cents(5_000) };
const failedCharge = {
  bidId: failedBidId,
  paymentIntentId: stripePaymentIntentId('pi_failed'),
  amountCents: cents(5_000),
};
const candidate: FallbackCandidate = { bidId: nextBidId, bidderId: bidderId('bidder-2'), amountCents: cents(4_000) };
const settlement = {
  auctionId,
  raceDate,
  attempt: 1,
  winner: failedBid,
  card: null,
  pinnedCard: null,
  hold: null,
  staleHolds: [],
} satisfies Settlement;

describe('RunnerUpFallback', () => {
  let db: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let notifier: DeepMockProxy<SettlementNotifier>;
  let warn: MockInstance;
  let fallback: RunnerUpFallback;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<SettleAuctionsUsecaseDb>();
    notifier = mockDeep<SettlementNotifier>();
    notifier.notify.mockResolvedValue(undefined);
    db.handOver.mockResolvedValue('handed_over');
    db.markPaymentFailed.mockResolvedValue(true);
    vi.useFakeTimers();
    vi.setSystemTime(now);
    fallback = new RunnerUpFallback(db, notifier);
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
  });

  function fallBack(): Promise<string> {
    return fallback.fallBackFrom({ settlement, failedBid, failedCharge });
  }

  describe('when a consenting runner-up exists', () => {
    beforeEach(() => {
      db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: 0 });
    });

    it('hands over to the runner-up', async () => {
      await expect(fallBack()).resolves.toBe('handed_over');

      expect(db.handOver).toHaveBeenCalledWith({ auctionId, failedBidId, failedCharge, nextBidId });
      expect(db.markPaymentFailed).not.toHaveBeenCalled();
    });

    it('notifies the failed bidder once as handed over', async () => {
      await fallBack();

      expect(notifier.notify).toHaveBeenCalledTimes(1);
      expect(notifier.notify).toHaveBeenCalledWith(auctionId, failedBidId, 'handed_over');
    });
  });

  describe('when given only the auction id and race date', () => {
    beforeEach(() => {
      db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: 0 });
    });

    it('hands over to the runner-up', async () => {
      const result = await fallback.fallBackFrom({ settlement: { auctionId, raceDate }, failedBid, failedCharge });

      expect(result).toBe('handed_over');
    });
  });

  describe('when no candidate exists', () => {
    beforeEach(() => {
      db.findFallbackCandidate.mockResolvedValue({ candidate: null, failedAttempts: 0 });
    });

    it('fails terminally and notifies payment failed', async () => {
      await expect(fallBack()).resolves.toBe('exhausted');

      expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedBidId, failedCharge });
      expect(notifier.notify).toHaveBeenCalledWith(auctionId, failedBidId, 'payment_failed');
      expect(db.handOver).not.toHaveBeenCalled();
    });
  });

  describe('when a strike reason is given', () => {
    const strike = { bidderId: failedBid.bidderId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED };

    function fallBackWithStrike(): Promise<string> {
      return fallback.fallBackFrom({
        settlement,
        failedBid,
        failedCharge,
        strikeReason: BIDDER_STRIKE_REASON.PAYMENT_FAILED,
      });
    }

    describe('and the candidate is handed over', () => {
      beforeEach(() => {
        db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: 0 });
      });

      it('charges the strike to the failed bidder in the hand over', async () => {
        await fallBackWithStrike();

        expect(db.handOver).toHaveBeenCalledWith({ auctionId, failedBidId, failedCharge, nextBidId, strike });
      });
    });

    describe('and the chain is exhausted', () => {
      beforeEach(() => {
        db.findFallbackCandidate.mockResolvedValue({ candidate: null, failedAttempts: 0 });
      });

      it('charges the strike to the failed bidder in the terminal failure', async () => {
        await fallBackWithStrike();

        expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedBidId, failedCharge, strike });
      });
    });
  });

  describe('when no strike reason is given', () => {
    it('carries no strike into the hand over', async () => {
      db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: 0 });

      await fallBack();

      expect(db.handOver.mock.calls[0][0]).not.toHaveProperty('strike', expect.anything());
    });

    it('carries no strike into the terminal failure', async () => {
      db.findFallbackCandidate.mockResolvedValue({ candidate: null, failedAttempts: 0 });

      await fallBack();

      expect(db.markPaymentFailed.mock.calls[0][0]).not.toHaveProperty('strike', expect.anything());
    });
  });

  describe('when the cap is reached', () => {
    beforeEach(() => {
      db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: MAX_PAYER_ATTEMPTS - 1 });
    });

    it('fails terminally even though a candidate exists', async () => {
      await expect(fallBack()).resolves.toBe('exhausted');

      expect(db.handOver).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when one attempt remains', () => {
    beforeEach(() => {
      db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: MAX_PAYER_ATTEMPTS - 2 });
    });

    it('still hands over', async () => {
      await expect(fallBack()).resolves.toBe('handed_over');
    });
  });

  describe('when the race has started', () => {
    it('fails terminally without looking for a candidate', async () => {
      const started = { ...settlement, raceDate: now };

      await expect(fallback.fallBackFrom({ settlement: started, failedBid, failedCharge })).resolves.toBe('exhausted');

      expect(db.findFallbackCandidate).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
      expect(notifier.notify).toHaveBeenCalledWith(auctionId, failedBidId, 'payment_failed');
    });
  });

  describe('when the race starts while the tick is running', () => {
    it('fails terminally using the current time, not the tick start', async () => {
      vi.setSystemTime(new Date(raceDate.getTime() + 1_000));

      await expect(fallBack()).resolves.toBe('exhausted');

      expect(db.findFallbackCandidate).not.toHaveBeenCalled();
    });
  });

  describe('when handOver loses the compare-and-set', () => {
    beforeEach(() => {
      db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: 0 });
      db.handOver.mockResolvedValue('conflict');
    });

    it('reports lost race and notifies nobody', async () => {
      await expect(fallBack()).resolves.toBe('lost_race');

      expect(notifier.notify).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when the runner-up is no longer available', () => {
    const otherCandidate: FallbackCandidate = {
      bidId: toBidId('bid-3'),
      bidderId: bidderId('bidder-3'),
      amountCents: cents(3_500),
    };

    describe('when another candidate exists', () => {
      beforeEach(() => {
        db.findFallbackCandidate
          .mockResolvedValueOnce({ candidate, failedAttempts: 0 })
          .mockResolvedValueOnce({ candidate: otherCandidate, failedAttempts: 0 });
        db.handOver.mockResolvedValueOnce('candidate_unavailable').mockResolvedValueOnce('handed_over');
      });

      it('hands over to the next candidate', async () => {
        await expect(fallBack()).resolves.toBe('handed_over');

        expect(db.handOver).toHaveBeenLastCalledWith({
          auctionId,
          failedBidId,
          failedCharge,
          nextBidId: otherCandidate.bidId,
        });
        expect(warn).toHaveBeenCalled();
      });
    });

    describe('when none is left', () => {
      beforeEach(() => {
        db.findFallbackCandidate
          .mockResolvedValueOnce({ candidate, failedAttempts: 0 })
          .mockResolvedValueOnce({ candidate: null, failedAttempts: 0 });
        db.handOver.mockResolvedValueOnce('candidate_unavailable');
      });

      it('fails terminally', async () => {
        await expect(fallBack()).resolves.toBe('exhausted');
      });
    });

    describe('when it keeps happening', () => {
      beforeEach(() => {
        db.findFallbackCandidate.mockResolvedValue({ candidate, failedAttempts: 0 });
        db.handOver.mockResolvedValue('candidate_unavailable');
      });

      it('gives up after one retry as deferred without notifying', async () => {
        await expect(fallBack()).resolves.toBe('deferred');

        expect(db.handOver).toHaveBeenCalledTimes(2);
        expect(notifier.notify).not.toHaveBeenCalled();
      });
    });
  });

  describe('when the terminal failure loses the compare-and-set', () => {
    beforeEach(() => {
      db.findFallbackCandidate.mockResolvedValue({ candidate: null, failedAttempts: 0 });
      db.markPaymentFailed.mockResolvedValue(false);
    });

    it('reports lost race and notifies nobody', async () => {
      await expect(fallBack()).resolves.toBe('lost_race');

      expect(notifier.notify).not.toHaveBeenCalled();
    });
  });
});
