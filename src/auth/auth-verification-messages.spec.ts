import type { NormalizedEmail } from '../common/email';
import { duplicateSignupNoticeMessage, emailVerificationMessage } from './auth-verification-messages';

const email = 'jamie@example.com' as NormalizedEmail;

describe('auth-verification-messages', () => {
  describe('emailVerificationMessage', () => {
    it('builds the verification kind and idempotency key', () => {
      const message = emailVerificationMessage({
        to: email,
        athleteName: 'Jamie Lee',
        verifyUrl: 'https://web.example.com/verify-email?token=raw-token',
        tokenId: 'token-record-1',
      });

      expect(message.kind).toBe('athlete_email_verification');
      expect(message.idempotencyKey).toBe('verify-email:token-record-1');
      expect(message.to).toBe(email);
    });

    it('includes the athlete name and verify url', () => {
      const message = emailVerificationMessage({
        to: email,
        athleteName: 'Jamie Lee',
        verifyUrl: 'https://web.example.com/verify-email?token=raw-token',
        tokenId: 'token-record-1',
      });

      expect(message.text).toContain('Jamie Lee');
      expect(message.text).toContain('https://web.example.com/verify-email?token=raw-token');
    });
  });

  describe('duplicateSignupNoticeMessage', () => {
    it('builds the duplicate kind and idempotency key', () => {
      const message = duplicateSignupNoticeMessage({
        to: email,
        loginUrl: 'https://web.example.com/login',
        keySuffix: 'athlete-1:123',
      });

      expect(message.kind).toBe('athlete_signup_duplicate_notice');
      expect(message.idempotencyKey).toBe('signup-dup:athlete-1:123');
      expect(message.to).toBe(email);
    });

    it('includes the login url', () => {
      const message = duplicateSignupNoticeMessage({
        to: email,
        loginUrl: 'https://web.example.com/login',
        keySuffix: 'athlete-1:123',
      });

      expect(message.text).toContain('https://web.example.com/login');
    });
  });
});
