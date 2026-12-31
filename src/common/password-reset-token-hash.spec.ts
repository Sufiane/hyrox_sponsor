import { passwordResetTokenHash } from './password-reset-token-hash';

describe('passwordResetTokenHash', () => {
  describe('when the value is 64 lowercase hex chars', () => {
    it('returns it', () => {
      expect(passwordResetTokenHash('a'.repeat(64))).toBe('a'.repeat(64));
    });
  });

  describe.each(['', 'A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64)])('when the value is %j', (raw) => {
    it('throws password_reset_token_hash_invalid', () => {
      expect(() => passwordResetTokenHash(raw)).toThrow('password_reset_token_hash_invalid');
    });
  });
});
