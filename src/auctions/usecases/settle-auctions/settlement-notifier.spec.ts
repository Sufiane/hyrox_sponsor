import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { auctionId as toAuctionId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { Notifier } from '../../../notifications/notifier';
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
  amountCents: cents(5_000),
  athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
  bidderEmail: normalizeEmail('sponsor@example.com'),
  isFallback: false,
};

describe('SettlementNotifier', () => {
  let db: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let notifier: DeepMockProxy<Notifier>;
  let warn: MockInstance;
  let settlementNotifier: SettlementNotifier;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<SettleAuctionsUsecaseDb>();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    db.loadNotificationContext.mockResolvedValue(context);
    settlementNotifier = new SettlementNotifier(db, notifier);
  });

  afterEach(() => {
    warn.mockRestore();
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
});
