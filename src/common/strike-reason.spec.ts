import { isStrikeReason } from './strike-reason';

describe('isStrikeReason', () => {
  describe('when the value is a known reason', () => {
    it.each(['proof_missed_deadline', 'dispute_refunded'])('accepts %s', (reason) => {
      expect(isStrikeReason(reason)).toBe(true);
    });
  });

  describe('when the value is unknown', () => {
    it.each(['', 'PROOF_MISSED_DEADLINE', 'late', 'strike_limit'])('rejects "%s"', (reason) => {
      expect(isStrikeReason(reason)).toBe(false);
    });
  });
});
