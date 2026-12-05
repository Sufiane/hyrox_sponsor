import { proofErrorMessage } from './proof-errors.ts';

const CODES = [
  'auction_not_found',
  'athlete_banned',
  'proof_not_awaiting',
  'race_not_started',
  'proof_deadline_passed',
  'proof_already_approved',
  'proof_media_type_unsupported',
  'proof_media_too_large',
  'proof_key_invalid',
  'proof_object_missing',
  'proof_state_changed',
  'validation_failed',
  'not_authenticated',
  'request_failed',
  'upload_failed',
];

describe('proofErrorMessage', () => {
  describe('when the code is known', () => {
    it.each(CODES)('has copy for %s', (code) => {
      expect(proofErrorMessage(code).length).toBeGreaterThan(0);
      expect(proofErrorMessage(code)).not.toBe(proofErrorMessage('unknown_code_xyz'));
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to generic copy', () => {
      expect(proofErrorMessage('nope')).toBe('Something went wrong. Try again.');
    });
  });

  describe('when the status is 429', () => {
    it('asks to wait', () => {
      expect(proofErrorMessage('anything', 429)).toMatch(/too many/i);
    });
  });
});
