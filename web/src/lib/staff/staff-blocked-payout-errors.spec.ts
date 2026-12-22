import { staffBlockedPayoutErrorMessage } from './staff-blocked-payout-errors.ts';

const CODES: [string, string][] = [
  ['blocked_payout_not_found', 'This payout is no longer blocked.'],
  ['athlete_banned', 'This athlete is banned and cannot be emailed.'],
  ['athlete_email_unverified', 'This athlete has not verified their email and cannot be emailed.'],
  ['nudge_too_soon', 'This athlete was already nudged in the last 24 hours.'],
  ['nudge_delivery_failed', 'The email could not be delivered. Try again.'],
  ['invalid_token', 'Your session has expired. Sign in again.'],
  ['not_authenticated', 'Sign in again to continue.'],
  ['request_failed', 'We could not reach the server. Check your connection and try again.'],
];

describe('staffBlockedPayoutErrorMessage', () => {
  describe('when the code is known', () => {
    it.each(CODES)('maps %s to its message', (code, message) => {
      expect(staffBlockedPayoutErrorMessage(code)).toBe(message);
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to generic copy', () => {
      expect(staffBlockedPayoutErrorMessage('nope')).toBe('Something went wrong. Try again.');
    });
  });

  describe('when the status is 429', () => {
    it('asks to wait', () => {
      expect(staffBlockedPayoutErrorMessage('nudge_too_soon', 429)).toBe(
        'Too many attempts. Wait a minute and try again.',
      );
    });
  });
});
