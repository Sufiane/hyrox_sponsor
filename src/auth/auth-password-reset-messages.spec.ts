import { normalizeEmail } from '../common/email';
import { passwordResetMessage } from './auth-password-reset-messages';

describe('passwordResetMessage', () => {
  const message = passwordResetMessage({
    to: normalizeEmail('jamie@example.com'),
    athleteName: 'Jamie',
    resetUrl: 'https://app.example/reset-password?token=abc',
    tokenId: 'tok-1',
    expiresInMinutes: 60,
  });

  it('uses the athlete_password_reset kind', () => {
    expect(message.kind).toBe('athlete_password_reset');
  });

  it('derives the idempotency key from the token id', () => {
    expect(message.idempotencyKey).toBe('password-reset:tok-1');
  });

  it('puts the link and the expiry in the body', () => {
    expect(message.text).toContain('https://app.example/reset-password?token=abc');
    expect(message.text).toContain('60 minutes');
  });
});
