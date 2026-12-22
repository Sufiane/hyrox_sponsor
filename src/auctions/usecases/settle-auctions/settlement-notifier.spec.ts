import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { athleteId, auctionId as toAuctionId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { paymentRecoveryToken } from '../../../common/payment-recovery-token';
import { Notifier } from '../../../notifications/notifier';
import type { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import type { NotificationContext } from './notification-context';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

const auctionId = toAuctionId('auction-1');
const bidId = toBidId('bid-1');
const context: NotificationContext = {
  auctionId,
  bidId,
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  raceTimezone: 'Europe/London',
  raceDate: new Date('2026-11-14T10:00:00Z'),
  proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
  actionDeadlineAt: null,
  recoveryLink: null,
  amountCents: cents(5_000),
  athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
  athleteId: athleteId('athlete-1'),
  payoutStatus: 'READY',
  bidderEmail: normalizeEmail('sponsor@example.com'),
  isFallback: false,
};

describe('SettlementNotifier', () => {
  let db: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let notifier: DeepMockProxy<Notifier>;
  let tokens: DeepMockProxy<PaymentRecoveryTokenService>;
  let baseUrl: string | undefined;
  let warn: MockInstance;
  let error: MockInstance;
  let settlementNotifier: SettlementNotifier;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    baseUrl = 'https://app.example.com';
    tokens = mockDeep<PaymentRecoveryTokenService>();
    tokens.issue.mockResolvedValue(paymentRecoveryToken('signed.jwt.value'));
    db = mockDeep<SettleAuctionsUsecaseDb>();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    db.loadNotificationContext.mockResolvedValue(context);
    const config = { get: vi.fn(() => baseUrl) } as unknown as ConfigService<EnvironmentVariables, true>;

    settlementNotifier = new SettlementNotifier(db, notifier, tokens, config);
  });

  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
  });

  describe('when the outcome is paid', () => {
    it('sends the bidder and athlete paid messages', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'paid');

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual([
        'settlement_paid_bidder',
        'settlement_paid_athlete',
      ]);
    });
  });

  describe('when the outcome is payment failed', () => {
    it('sends the bidder and athlete failed messages', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'payment_failed');

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual([
        'settlement_failed_bidder',
        'settlement_failed_athlete',
      ]);
    });
  });

  describe('when the outcome is handed over', () => {
    it('sends only the failed bidder message', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'handed_over');

      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual(['settlement_failed_bidder']);
    });
  });

  describe('when notifying', () => {
    it('loads the context for the given bid', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'paid');

      expect(db.loadNotificationContext).toHaveBeenCalledWith(auctionId, bidId);
    });
  });

  describe('when the athlete payouts are not ready', () => {
    beforeEach(() => {
      db.loadNotificationContext.mockResolvedValue({ ...context, payoutStatus: 'INCOMPLETE' });
    });

    describe('and the outcome is paid', () => {
      it('warns with the auction, athlete and status', async () => {
        await settlementNotifier.notify(auctionId, bidId, 'paid');

        expect(warn).toHaveBeenCalledWith(
          'settlement_payout_blocked auction=auction-1 athlete=athlete-1 status=INCOMPLETE',
        );
      });

      it('sends the athlete message with the payouts link', async () => {
        await settlementNotifier.notify(auctionId, bidId, 'paid');

        expect(notifier.send.mock.calls[1][0]).toMatchObject({
          kind: 'settlement_paid_athlete',
          text: expect.stringContaining('https://app.example.com/account/payouts'),
        });
      });

      it('never logs an email address', async () => {
        await settlementNotifier.notify(auctionId, bidId, 'paid');

        expect(warn.mock.calls.flat().join(' ')).not.toContain('@');
      });
    });

    describe('and the outcome is not paid', () => {
      it.each(['payment_failed', 'handed_over'] as const)('does not warn for %s', async (outcome) => {
        await settlementNotifier.notify(auctionId, bidId, outcome);

        expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('settlement_payout_blocked'));
      });
    });
  });

  describe('when the athlete payouts are ready', () => {
    it('does not warn about blocked payouts', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'paid');

      expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('settlement_payout_blocked'));
    });
  });

  describe('when sending the first message fails', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValueOnce(new Error('provider said sponsor@example.com is bad'));
    });

    it('still sends the second message', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'paid');

      expect(notifier.send).toHaveBeenCalledTimes(2);
    });

    it('resolves and logs the error class without its message', async () => {
      await expect(settlementNotifier.notify(auctionId, bidId, 'paid')).resolves.toBeUndefined();

      const logged = warn.mock.calls.flat().join(' ');

      expect(logged).toContain('Error');
      expect(logged).not.toContain('sponsor@example.com');
    });
  });

  describe('when the context cannot be loaded', () => {
    beforeEach(() => {
      db.loadNotificationContext.mockRejectedValue(new Error('db down'));
    });

    it('resolves and sends nothing', async () => {
      await expect(settlementNotifier.notify(auctionId, bidId, 'paid')).resolves.toBeUndefined();

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when the bid is not found', () => {
    beforeEach(() => {
      db.loadNotificationContext.mockResolvedValue(null);
    });

    it('sends nothing and warns', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'payment_failed');

      expect(notifier.send).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when the outcome is action required', () => {
    const deadline = new Date('2026-11-15T10:00:00Z');

    beforeEach(() => {
      db.loadNotificationContext.mockResolvedValue({ ...context, actionDeadlineAt: deadline });
    });

    it('issues a token for the bid with the stored deadline', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'action_required');

      expect(tokens.issue).toHaveBeenCalledWith({ auctionId, bidId }, deadline);
    });

    it('sends only the bidder message carrying the link', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'action_required');

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send.mock.calls[0][0]).toMatchObject({
        kind: 'settlement_action_required_bidder',
        to: 'sponsor@example.com',
        idempotencyKey: 'auction-1:bid-1:settlement_action_required_bidder',
        text: expect.stringContaining('https://app.example.com/pay/signed.jwt.value'),
      });
    });

    it('never logs the token or the link', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'action_required');

      const logged = [...warn.mock.calls, ...error.mock.calls].flat().join(' ');

      expect(logged).not.toContain('signed.jwt.value');
    });

    describe('and the token cannot be issued', () => {
      beforeEach(() => {
        tokens.issue.mockRejectedValue(new Error('secret signed.jwt.value'));
      });

      it('resolves, sends nothing and logs only the error class', async () => {
        await expect(settlementNotifier.notify(auctionId, bidId, 'action_required')).resolves.toBeUndefined();

        expect(notifier.send).not.toHaveBeenCalled();
        expect(warn.mock.calls.flat().join(' ')).not.toContain('signed.jwt.value');
      });
    });

    describe('and sending fails', () => {
      beforeEach(() => {
        notifier.send.mockRejectedValue(new Error(`link https://app.example.com/pay/signed.jwt.value`));
      });

      it('resolves without logging the link', async () => {
        await expect(settlementNotifier.notify(auctionId, bidId, 'action_required')).resolves.toBeUndefined();

        expect(warn.mock.calls.flat().join(' ')).not.toContain('signed.jwt.value');
      });
    });
  });

  describe('when the outcome is action required without a stored deadline', () => {
    it('logs an error and sends nothing', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'action_required');

      expect(error).toHaveBeenCalled();
      expect(tokens.issue).not.toHaveBeenCalled();
      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when the outcome is action required and PAYMENT_RECOVERY_BASE_URL is unset', () => {
    beforeEach(() => {
      baseUrl = undefined;
      db.loadNotificationContext.mockResolvedValue({ ...context, actionDeadlineAt: new Date('2026-11-15T10:00:00Z') });
    });

    it('logs an error and sends nothing', async () => {
      await settlementNotifier.notify(auctionId, bidId, 'action_required');

      expect(error).toHaveBeenCalled();
      expect(tokens.issue).not.toHaveBeenCalled();
      expect(notifier.send).not.toHaveBeenCalled();
    });
  });
});
