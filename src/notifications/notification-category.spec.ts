import { categoryOf } from './notification-category';

describe('categoryOf', () => {
  describe('when the kind is a reminder', () => {
    it.each([
      'proof_deadline_reminder_athlete',
      'auction_waiting_for_payouts',
      'payout_setup_reminder',
      'payout_setup_nudge',
    ] as const)('returns REMINDERS for %s', (kind) => {
      expect(categoryOf(kind)).toBe('REMINDERS');
    });
  });

  describe('when the kind is an outbid alert', () => {
    it('returns OUTBID', () => {
      expect(categoryOf('bid_outbid_bidder')).toBe('OUTBID');
    });
  });

  describe('when the kind is transactional', () => {
    it.each([
      'settlement_paid_bidder',
      'athlete_password_reset',
      'athlete_banned',
      'proof_approved_athlete',
      'proof_approved_bidder',
      'proof_rejected_athlete',
    ] as const)('returns null for %s', (kind) => {
      expect(categoryOf(kind)).toBeNull();
    });
  });
});
