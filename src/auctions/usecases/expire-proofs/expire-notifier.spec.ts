import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { athleteId as toAthleteId, auctionId as toAuctionId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import { ExpireNotifier } from './expire-notifier';
import type { ExpireTarget, RemindTarget } from './expire-proofs.usecase.db';

const WEB_BASE_URL = 'http://localhost:5173';

function expireTarget(overrides: Partial<ExpireTarget> = {}): ExpireTarget {
  return {
    auctionId: toAuctionId('auction-1'),
    attempt: 1,
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    proofDeadlineAt: new Date('2026-11-09T06:00:00Z'),
    athlete: {
      athleteId: toAthleteId('athlete-1'),
      name: 'Alex Runner',
      email: normalizeEmail('alex@example.com'),
    },
    bidder: { bidderId: 'bidder-1' as never, email: normalizeEmail('bidder@example.com') },
    wonBid: { bidId: toBidId('bid-1'), amountCents: cents(1_000) },
    captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(1_000) },
    ...overrides,
  };
}

function remindTarget(overrides: Partial<RemindTarget> = {}): RemindTarget {
  return {
    auctionId: toAuctionId('auction-1'),
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    proofDeadlineAt: new Date('2026-11-09T18:00:00Z'),
    athlete: {
      athleteId: toAthleteId('athlete-1'),
      name: 'Alex Runner',
      email: normalizeEmail('alex@example.com'),
    },
    ...overrides,
  };
}

describe('ExpireNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let expireNotifier: ExpireNotifier;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const config = { get: vi.fn().mockReturnValue(WEB_BASE_URL) } as unknown as ConfigService<
      EnvironmentVariables,
      true
    >;
    expireNotifier = new ExpireNotifier(notifier, config);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when sending a reminder', () => {
    it('sends the reminder to the athlete once', async () => {
      await expireNotifier.notifyReminder(remindTarget());

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'proof_deadline_reminder_athlete',
          to: 'alex@example.com',
          idempotencyKey: 'auction-1:proof_deadline_reminder_athlete',
        }),
      );
    });

    it('links to the athlete proofs page', async () => {
      await expireNotifier.notifyReminder(remindTarget());

      const [message] = notifier.send.mock.calls[0];

      expect(message.text).toContain('http://localhost:5173/account/proofs');
    });
  });

  describe('when sending refund notices', () => {
    it('sends both the bidder and the athlete message once each', async () => {
      await expireNotifier.notifyRefund(expireTarget(), cents(59), cents(941));

      expect(notifier.send).toHaveBeenCalledTimes(2);
      expect(notifier.send).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ kind: 'proof_expired_refund_bidder', to: 'bidder@example.com' }),
      );
      expect(notifier.send).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ kind: 'proof_expired_refund_athlete', to: 'alex@example.com' }),
      );
    });

    it('skips the bidder message when there is no bidder', async () => {
      await expireNotifier.notifyRefund(expireTarget({ bidder: null }), cents(59), cents(941));

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'proof_expired_refund_athlete' }));
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when sending a ban notice', () => {
    const ban = { bannedAt: new Date('2026-11-09T06:00:01Z'), activeCount: 3 };

    it('sends the athlete_banned message to the athlete', async () => {
      await expireNotifier.notifyBan(expireTarget(), ban);

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'athlete_banned',
          to: 'alex@example.com',
          idempotencyKey: `athlete-1:athlete_banned:${ban.bannedAt.getTime()}`,
        }),
      );
    });

    describe('when the send fails', () => {
      beforeEach(() => {
        notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
      });

      it('resolves without logging the recipient', async () => {
        await expect(expireNotifier.notifyBan(expireTarget(), ban)).resolves.toBeUndefined();

        const logged = warn.mock.calls.flat().join(' ');

        expect(logged).toContain('Error');
        expect(logged).not.toContain('alex@example.com');
      });
    });
  });

  describe('when sending fails', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
    });

    it('resolves the reminder without logging the recipient', async () => {
      await expect(expireNotifier.notifyReminder(remindTarget())).resolves.toBeUndefined();

      const logged = warn.mock.calls.flat().join(' ');

      expect(logged).toContain('Error');
      expect(logged).not.toContain('alex@example.com');
    });

    it('resolves the refund without logging the recipient', async () => {
      await expect(expireNotifier.notifyRefund(expireTarget(), cents(59), cents(941))).resolves.toBeUndefined();

      const logged = warn.mock.calls.flat().join(' ');

      expect(logged).toContain('Error');
      expect(logged).not.toContain('alex@example.com');
    });
  });
});
