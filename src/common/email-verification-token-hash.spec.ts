import { InvalidValueError } from './domain-error';
import { emailVerificationTokenHash } from './email-verification-token-hash';

describe('emailVerificationTokenHash', () => {
  describe('when the value is 64 lowercase hex chars', () => {
    it('returns it', () => {
      const value = 'b'.repeat(64);

      expect(emailVerificationTokenHash(value)).toBe(value);
    });
  });

  describe('when the length is wrong', () => {
    it('throws email_verification_token_hash_invalid', () => {
      expect(() => emailVerificationTokenHash('b'.repeat(63))).toThrow(InvalidValueError);
      expect(() => emailVerificationTokenHash('b'.repeat(63))).toThrow('email_verification_token_hash_invalid');
    });
  });

  describe('when the value has uppercase chars', () => {
    it('throws email_verification_token_hash_invalid', () => {
      expect(() => emailVerificationTokenHash('B'.repeat(64))).toThrow(InvalidValueError);
      expect(() => emailVerificationTokenHash('B'.repeat(64))).toThrow('email_verification_token_hash_invalid');
    });
  });

  describe('when the value has non-hex chars', () => {
    it('throws email_verification_token_hash_invalid', () => {
      expect(() => emailVerificationTokenHash('z'.repeat(64))).toThrow(InvalidValueError);
      expect(() => emailVerificationTokenHash('z'.repeat(64))).toThrow('email_verification_token_hash_invalid');
    });
  });
});
