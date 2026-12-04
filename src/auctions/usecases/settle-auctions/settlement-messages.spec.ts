import { normalizeEmail } from '../../../common/email';
import { auctionId, bidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { settlementMessages } from './settlement-messages';
import type { NotificationContext } from './notification-context';

const context: NotificationContext = {
  auctionId: auctionId('auction-1'),
  bidId: bidId('bid-1'),
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  raceTimezone: 'Europe/London',
  raceDate: new Date('2026-11-14T10:00:00Z'),
  proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
  amountCents: cents(5_000),
  athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
  bidderEmail: normalizeEmail('sponsor@example.com'),
};

describe('settlementMessages', () => {
  describe('when the outcome is paid', () => {
    const [bidder, athlete] = settlementMessages('paid', context);

    it('addresses the bidder first and the athlete second', () => {
      expect(bidder.to).toBe('sponsor@example.com');
      expect(athlete.to).toBe('alex@example.com');
    });

    it('uses the paid kinds', () => {
      expect(bidder.kind).toBe('settlement_paid_bidder');
      expect(athlete.kind).toBe('settlement_paid_athlete');
    });

    it('tells the bidder the amount, zone, race and deadline', () => {
      expect(bidder.text).toContain('$50.00');
      expect(bidder.text).toContain('left pec');
      expect(bidder.text).toContain('Hyrox London');
      expect(bidder.text).toContain('Alex Runner');
      expect(bidder.text).toContain('November 16, 2026');
    });

    it('tells the athlete the next step without amount or bidder email', () => {
      expect(athlete.text).toContain('November 16, 2026');
      expect(athlete.text).not.toContain('$');
      expect(athlete.text).not.toContain('sponsor@example.com');
    });

    it('keys each message by auction, bid and kind', () => {
      expect(bidder.idempotencyKey).toBe('auction-1:bid-1:settlement_paid_bidder');
      expect(athlete.idempotencyKey).toBe('auction-1:bid-1:settlement_paid_athlete');
    });
  });

  describe('when the outcome is paid and no proof deadline is stored', () => {
    it('falls back to generic wording', () => {
      const [bidder] = settlementMessages('paid', { ...context, proofDeadlineAt: null });

      expect(bidder.text).toContain('the proof deadline');
    });
  });

  describe('when the outcome is payment failed', () => {
    const [bidder, athlete] = settlementMessages('payment_failed', context);

    it('uses the failed kinds', () => {
      expect(bidder.kind).toBe('settlement_failed_bidder');
      expect(athlete.kind).toBe('settlement_failed_athlete');
    });

    it('tells the bidder that nothing was taken and no action is needed', () => {
      expect(bidder.text).toContain('No payment was taken');
      expect(bidder.text).toContain('No action is needed');
    });

    it('tells the athlete the spot is not sponsored without bidder details', () => {
      expect(athlete.text).toContain('not sponsored');
      expect(athlete.text).not.toContain('$');
      expect(athlete.text).not.toContain('sponsor@example.com');
    });
  });

  describe('when the outcome is handed over', () => {
    const messages = settlementMessages('handed_over', context);

    it('messages only the failed bidder', () => {
      expect(messages.map((message) => message.kind)).toEqual(['settlement_failed_bidder']);
      expect(messages[0].to).toBe('sponsor@example.com');
    });
  });

  describe('when the zone is ASS', () => {
    it('labels it glutes', () => {
      const [bidder] = settlementMessages('paid', { ...context, zone: 'ASS' });

      expect(bidder.text).toContain('glutes');
    });
  });

  describe('when the zone has no label', () => {
    it('humanizes the enum name', () => {
      const [bidder] = settlementMessages('paid', { ...context, zone: 'SOME_NEW_ZONE' });

      expect(bidder.text).toContain('some new zone');
    });
  });
});
