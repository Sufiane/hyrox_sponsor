import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { athleteId as toAthleteId, auctionId as toAuctionId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import { BATCH_SIZE } from '../../process-in-batches';
import { ExpireNotifier } from './expire-notifier';
import { EXPIRY_LEASE_MILLIS, ExpireProofsUsecase, REMINDER_WINDOW_MILLIS } from './expire-proofs.usecase';
import { ExpireProofsUsecaseDb, type ExpireTarget, type RemindTarget } from './expire-proofs.usecase.db';

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const remindBefore = new Date('2026-11-09T18:00:00Z');
const auctionId = toAuctionId('auction-1');

function target(overrides: Partial<ExpireTarget> = {}): ExpireTarget {
  return {
    auctionId,
    attempt: 1,
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    proofDeadlineAt: new Date('2026-11-09T05:00:00Z'),
    athlete: { athleteId: toAthleteId('athlete-1'), name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
    bidder: { bidderId: 'bidder-1' as never, email: normalizeEmail('bidder@example.com') },
    wonBid: { bidId: 'bid-1' as never, amountCents: cents(1_000) },
    captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(1_000) },
    ...overrides,
  };
}

function remindTarget(overrides: Partial<RemindTarget> = {}): RemindTarget {
  return {
    auctionId,
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    proofDeadlineAt: new Date('2026-11-09T18:00:00Z'),
    athlete: { athleteId: toAthleteId('athlete-1'), name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
    ...overrides,
  };
}

describe('ExpireProofsUsecase', () => {
  let db: DeepMockProxy<ExpireProofsUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<ExpireNotifier>;
  let usecase: ExpireProofsUsecase;
  let error: MockInstance;

  beforeEach(async () => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    db = mockDeep<ExpireProofsUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    notifier = mockDeep<ExpireNotifier>();
    notifier.notifyReminder.mockResolvedValue(undefined);
    notifier.notifyRefund.mockResolvedValue(undefined);
    notifier.notifyBan.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        ExpireProofsUsecase,
        { provide: ExpireProofsUsecaseDb, useValue: db },
        { provide: StripeGateway, useValue: stripe },
        { provide: ExpireNotifier, useValue: notifier },
      ],
    }).compile();
    usecase = moduleRef.get(ExpireProofsUsecase);
    db.findRemindable.mockResolvedValue([]);
    db.findExpirable.mockResolvedValueOnce([target()]).mockResolvedValue([]);
    db.claim.mockResolvedValue(true);
    db.loadExpireTarget.mockResolvedValue(target());
    db.markExpired.mockResolvedValue({ moved: true, ban: null });
    stripe.refundPaymentIntent.mockResolvedValue({ outcome: 'refunded' });
  });

  afterEach(() => {
    error.mockRestore();
  });

  it('looks for expirable auctions whose lease is older than five minutes', async () => {
    expect(staleBefore.getTime()).toBe(now.getTime() - EXPIRY_LEASE_MILLIS);
    expect(REMINDER_WINDOW_MILLIS).toBe(43_200_000);

    await usecase.execute(now);

    expect(db.findRemindable).toHaveBeenCalledWith(now, remindBefore, null, BATCH_SIZE);
    expect(db.findExpirable).toHaveBeenCalledWith(now, staleBefore, null, BATCH_SIZE);
    expect(db.claim).toHaveBeenCalledWith(auctionId, now, staleBefore);
  });

  describe('when reminding', () => {
    beforeEach(() => {
      db.findRemindable.mockResolvedValueOnce([remindTarget()]).mockResolvedValue([]);
      db.findExpirable.mockReset();
      db.findExpirable.mockResolvedValue([]);
      db.claimReminder.mockResolvedValue(true);
    });

    it('claims the reminder and notifies the athlete', async () => {
      const totals = await usecase.execute(now);

      expect(db.claimReminder).toHaveBeenCalledWith(auctionId, now);
      expect(notifier.notifyReminder).toHaveBeenCalledWith(remindTarget());
      expect(totals).toEqual({ remindersSent: 1, forfeited: 0, deferred: 0 });
    });

    it('counts the reminder when the notifier absorbs the send failure', async () => {
      notifier.notifyReminder.mockResolvedValue(undefined);
      db.claimReminder.mockResolvedValue(true);

      const totals = await usecase.execute(now);

      expect(totals.remindersSent).toBe(1);
    });
  });

  describe('when another instance holds the reminder', () => {
    beforeEach(() => {
      db.findRemindable.mockResolvedValueOnce([remindTarget()]).mockResolvedValue([]);
      db.findExpirable.mockReset();
      db.findExpirable.mockResolvedValue([]);
      db.claimReminder.mockResolvedValue(false);
    });

    it('sends nothing', async () => {
      const totals = await usecase.execute(now);

      expect(notifier.notifyReminder).not.toHaveBeenCalled();
      expect(totals.remindersSent).toBe(0);
    });
  });

  describe('when another instance holds the lease', () => {
    beforeEach(() => {
      db.claim.mockResolvedValue(false);
    });

    it('touches neither stripe nor the commit', async () => {
      const totals = await usecase.execute(now);

      expect(db.loadExpireTarget).not.toHaveBeenCalled();
      expect(stripe.refundPaymentIntent).not.toHaveBeenCalled();
      expect(db.markExpired).not.toHaveBeenCalled();
      expect(totals).toEqual({ remindersSent: 0, forfeited: 0, deferred: 0 });
    });
  });

  describe('when the expire target cannot be loaded', () => {
    beforeEach(() => {
      db.loadExpireTarget.mockResolvedValue(null);
    });

    it('counts nothing', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 0 });
    });
  });

  describe('when the claim throws', () => {
    beforeEach(() => {
      db.claim.mockRejectedValue(new Error('db down'));
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 1 });
    });

    it('logs the deferral without an attempt count', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      expect(error).not.toHaveBeenCalledWith(expect.stringContaining('attempt'));
    });
  });

  describe('when the refund throws', () => {
    beforeEach(() => {
      stripe.refundPaymentIntent.mockRejectedValue(new Error('network'));
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 1 });
    });

    it('logs the deferral with the attempt count', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('(attempt 1)'));
    });

    it('skips the commit', async () => {
      await usecase.execute(now);

      expect(db.markExpired).not.toHaveBeenCalled();
    });
  });

  describe('when there is no winning bid', () => {
    beforeEach(() => {
      db.loadExpireTarget.mockResolvedValue(target({ wonBid: null }));
    });

    it('counts it deferred and skips stripe', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 1 });

      expect(stripe.refundPaymentIntent).not.toHaveBeenCalled();
    });

    it('logs the missing bid at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
    });
  });

  describe('when there is no captured escrow', () => {
    beforeEach(() => {
      db.loadExpireTarget.mockResolvedValue(target({ captured: null }));
    });

    it('counts it deferred and skips stripe', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 1 });

      expect(stripe.refundPaymentIntent).not.toHaveBeenCalled();
    });
  });

  describe('when the captured amount does not match the winning bid', () => {
    beforeEach(() => {
      db.loadExpireTarget.mockResolvedValue(
        target({ captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(900) } }),
      );
    });

    it('counts it deferred and skips stripe', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 1 });

      expect(stripe.refundPaymentIntent).not.toHaveBeenCalled();
    });

    it('logs the mismatch at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('does not match'));
    });
  });

  describe('when the refund amount is zero', () => {
    beforeEach(() => {
      db.loadExpireTarget.mockResolvedValue(
        target({
          wonBid: { bidId: 'bid-1' as never, amountCents: cents(20) },
          captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(20) },
        }),
      );
    });

    it('skips the stripe call and still commits', async () => {
      const totals = await usecase.execute(new Date());

      expect(stripe.refundPaymentIntent).not.toHaveBeenCalled();
      expect(totals.forfeited).toBe(1);
    });

    it('commits without a refund row', async () => {
      await usecase.execute(new Date());

      expect(db.markExpired).toHaveBeenCalledWith(
        expect.objectContaining({ refund: null, refundCents: 0, processingFeeCents: 20 }),
      );
    });
  });

  describe('when the refund is not ready', () => {
    beforeEach(() => {
      stripe.refundPaymentIntent.mockResolvedValue({ outcome: 'refund_not_ready', reason: 'pending' });
    });

    it('counts it deferred and keeps the lease', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 1 });

      expect(db.markExpired).not.toHaveBeenCalled();
    });

    it('logs the reason at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('pending'));
    });
  });

  describe('when everything is eligible', () => {
    it('refunds the gross minus the processing fee', async () => {
      await usecase.execute(now);

      expect(stripe.refundPaymentIntent).toHaveBeenCalledWith({
        paymentIntentId: 'pi_1',
        amountCents: 941,
        auctionId,
        bidId: 'bid-1',
        attempt: 1,
      });
    });

    it('commits the forfeited fee and the refund', async () => {
      await usecase.execute(now);

      expect(db.markExpired).toHaveBeenCalledWith({
        auctionId,
        refund: { bidId: 'bid-1', paymentIntentId: 'pi_1', amountCents: 941 },
        processingFeeCents: 59,
        refundCents: 941,
        athleteId: 'athlete-1',
        deadlineAt: new Date('2026-11-09T05:00:00Z'),
        claimedAt: now,
      });
    });

    it('notifies both parties and counts it forfeited', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 1, deferred: 0 });

      expect(notifier.notifyRefund).toHaveBeenCalledWith(target(), cents(59), cents(941));
    });
  });

  describe('when a later attempt already refunded', () => {
    beforeEach(() => {
      db.loadExpireTarget.mockResolvedValue(target({ attempt: 3 }));
      stripe.refundPaymentIntent.mockResolvedValue({ outcome: 'already_refunded' });
    });

    it('still commits and counts it forfeited', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 1, deferred: 0 });

      expect(db.markExpired).toHaveBeenCalled();
    });
  });

  describe('when another writer expired the auction first', () => {
    beforeEach(() => {
      db.markExpired.mockResolvedValue({ moved: false });
    });

    it('counts nothing and skips the notification', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 0, deferred: 0 });

      expect(notifier.notifyRefund).not.toHaveBeenCalled();
    });
  });

  describe('when the expiry bans the athlete', () => {
    const ban = { bannedAt: new Date('2026-11-09T06:00:01Z'), activeCount: 3 };

    let warn: MockInstance;

    beforeEach(() => {
      warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      db.markExpired.mockResolvedValue({ moved: true, ban });
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('logs a warning with the athlete id', async () => {
      await usecase.execute(now);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('athlete-1'));
    });

    it('sends the ban notice after the refund notice', async () => {
      await usecase.execute(now);

      expect(notifier.notifyBan).toHaveBeenCalledWith(expect.objectContaining({ auctionId: 'auction-1' }), ban);
      expect(notifier.notifyRefund.mock.invocationCallOrder[0]).toBeLessThan(
        notifier.notifyBan.mock.invocationCallOrder[0],
      );
    });

    it('counts the auction forfeited', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({ remindersSent: 0, forfeited: 1, deferred: 0 });
    });
  });

  describe('when the expiry does not ban the athlete', () => {
    let warn: MockInstance;

    beforeEach(() => {
      warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('sends no ban notice', async () => {
      await usecase.execute(now);

      expect(notifier.notifyBan).not.toHaveBeenCalled();
    });

    it('does not log a ban warning', async () => {
      await usecase.execute(now);

      expect(warn).not.toHaveBeenCalled();
    });
  });

  describe('when the first page is full', () => {
    beforeEach(() => {
      const fullPage = Array.from({ length: BATCH_SIZE }, (_, index) =>
        target({ auctionId: toAuctionId(`auction-${index}`) }),
      );
      db.findExpirable.mockReset();
      db.findExpirable.mockResolvedValueOnce(fullPage).mockResolvedValue([]);
      db.claim.mockResolvedValue(false);
    });

    it('fetches the next page after the last auction id', async () => {
      await usecase.execute(now);

      expect(db.findExpirable).toHaveBeenNthCalledWith(2, now, staleBefore, `auction-${BATCH_SIZE - 1}`, BATCH_SIZE);
    });
  });
});
