import { staffProofErrorMessage } from './staff-proof-errors.ts';

const CODES: [string, string][] = [
  ['proof_not_found', 'This proof could not be found.'],
  ['proof_not_pending', 'This proof was already reviewed by someone else.'],
  ['proof_not_awaiting', 'This sponsorship is no longer waiting for proof.'],
  ['proof_media_changed', 'The athlete submitted new media.'],
  ['proof_review_conflict', 'This proof was already reviewed by someone else.'],
  ['validation_failed', 'Check the details and try again.'],
  ['rejection_reason_required', 'A reason is required to reject this proof.'],
  ['invalid_token', 'Your session has expired. Sign in again.'],
  ['not_authenticated', 'Sign in again to continue.'],
  ['request_failed', 'We could not reach the server. Check your connection and try again.'],
];

describe('staffProofErrorMessage', () => {
  describe('when the code is known', () => {
    it.each(CODES)('maps %s to its message', (code, message) => {
      expect(staffProofErrorMessage(code)).toBe(message);
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to generic copy', () => {
      expect(staffProofErrorMessage('nope')).toBe('Something went wrong. Try again.');
    });

    it('maps an unknown code to the same fallback', () => {
      expect(staffProofErrorMessage('unknown_code_xyz')).toBe('Something went wrong. Try again.');
    });
  });

  describe('when the status is 429', () => {
    it('asks to wait', () => {
      expect(staffProofErrorMessage('anything', 429)).toBe('Too many attempts. Wait a minute and try again.');
    });

    it('asks to wait for a known code too', () => {
      expect(staffProofErrorMessage('proof_not_found', 429)).toBe('Too many attempts. Wait a minute and try again.');
    });
  });
});
