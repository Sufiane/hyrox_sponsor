import { STAFF_BIB_STALE_CODES, staffBibErrorMessage } from './staff-bib-errors.ts';

const CODES: [string, string][] = [
  ['race_entry_not_found', 'This bib entry could not be found.'],
  ['verification_document_not_found', 'This entry has no bib document to review.'],
  ['verification_not_pending', 'This bib was already reviewed by someone else.'],
  ['verification_document_changed', 'The athlete uploaded a new document.'],
  ['rejection_reason_required', 'A reason is required to reject this bib.'],
  ['validation_failed', 'Check the details and try again.'],
  ['invalid_token', 'Your session has expired. Sign in again.'],
  ['not_authenticated', 'Sign in again to continue.'],
  ['request_failed', 'We could not reach the server. Check your connection and try again.'],
];

describe('staffBibErrorMessage', () => {
  describe('when the code is known', () => {
    it.each(CODES)('maps %s to its message', (code, message) => {
      expect(staffBibErrorMessage(code)).toBe(message);
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to generic copy', () => {
      expect(staffBibErrorMessage('nope')).toBe('Something went wrong. Try again.');
    });
  });

  describe('when the status is 429', () => {
    it('asks to wait', () => {
      expect(staffBibErrorMessage('race_entry_not_found', 429)).toBe('Too many attempts. Wait a minute and try again.');
    });
  });

  describe('stale codes', () => {
    it('cover the review conflicts and not found', () => {
      expect([...STAFF_BIB_STALE_CODES].sort()).toEqual([
        'race_entry_not_found',
        'verification_document_changed',
        'verification_not_pending',
      ]);
    });
  });
});
