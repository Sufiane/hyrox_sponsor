import { STAFF_RESULT_STALE_CODES, staffResultErrorMessage } from './staff-result-errors.ts';

const CODES: [string, string][] = [
  ['race_result_not_found', 'This race result could not be found.'],
  ['result_not_pending', 'This result was already reviewed by someone else.'],
  ['result_changed', 'The athlete resubmitted this result.'],
  ['rejection_reason_required', 'A reason is required to reject this result.'],
  ['validation_failed', 'Check the details and try again.'],
  ['invalid_token', 'Your session has expired. Sign in again.'],
  ['not_authenticated', 'Sign in again to continue.'],
  ['request_failed', 'We could not reach the server. Check your connection and try again.'],
];

describe('staffResultErrorMessage', () => {
  describe('when the code is known', () => {
    it.each(CODES)('maps %s to its message', (code, message) => {
      expect(staffResultErrorMessage(code)).toBe(message);
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to generic copy', () => {
      expect(staffResultErrorMessage('nope')).toBe('Something went wrong. Try again.');
    });
  });

  describe('when the status is 429', () => {
    it('asks to wait', () => {
      expect(staffResultErrorMessage('result_changed', 429)).toBe('Too many attempts. Wait a minute and try again.');
    });
  });

  describe('stale codes', () => {
    it('cover the review conflicts and not found', () => {
      expect([...STAFF_RESULT_STALE_CODES].sort()).toEqual([
        'race_result_not_found',
        'result_changed',
        'result_not_pending',
      ]);
    });
  });
});
