import { InvalidValueError } from './domain-error';
import { paymentRecoveryToken } from './payment-recovery-token';

const validToken = 'aaa.bbb.ccc';

describe('paymentRecoveryToken', () => {
  describe('when the value is a three-segment base64url token', () => {
    it('returns it trimmed', () => {
      expect(paymentRecoveryToken(`  ${validToken} `)).toBe(validToken);
    });
  });

  describe.each([
    ['empty', ''],
    ['two segments', 'aaa.bbb'],
    ['containing a space', 'aaa.bb b.ccc'],
    ['longer than 1024 characters', `${'a'.repeat(1025)}.b.c`],
  ])('when the value is %s', (_name, value) => {
    it('throws payment_recovery_token_invalid', () => {
      expect(() => paymentRecoveryToken(value)).toThrow(InvalidValueError);
      expect(() => paymentRecoveryToken(value)).toThrow('payment_recovery_token_invalid');
    });
  });
});
