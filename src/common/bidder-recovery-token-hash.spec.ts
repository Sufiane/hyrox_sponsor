import { bidderRecoveryTokenHash } from './bidder-recovery-token-hash';
import { InvalidValueError } from './domain-error';

describe('bidderRecoveryTokenHash', () => {
  describe('when the value is 64 lowercase hex chars', () => {
    it('returns it', () => {
      const value = 'b'.repeat(64);

      expect(bidderRecoveryTokenHash(value)).toBe(value);
    });
  });

  describe('when the length is wrong', () => {
    it('throws bidder_recovery_token_hash_invalid', () => {
      expect(() => bidderRecoveryTokenHash('b'.repeat(63))).toThrow(InvalidValueError);
      expect(() => bidderRecoveryTokenHash('b'.repeat(63))).toThrow('bidder_recovery_token_hash_invalid');
    });
  });

  describe('when the value is empty', () => {
    it('throws bidder_recovery_token_hash_invalid', () => {
      expect(() => bidderRecoveryTokenHash('')).toThrow('bidder_recovery_token_hash_invalid');
    });
  });

  describe('when the value has uppercase chars', () => {
    it('throws bidder_recovery_token_hash_invalid', () => {
      expect(() => bidderRecoveryTokenHash('B'.repeat(64))).toThrow('bidder_recovery_token_hash_invalid');
    });
  });
});
