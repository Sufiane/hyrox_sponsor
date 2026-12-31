import { normalizeEmail } from '../common/email';
import { staffPasswordResetMessage } from './staff-password-reset-messages';

describe('staffPasswordResetMessage', () => {
  const message = staffPasswordResetMessage({
    to: normalizeEmail('jane@example.com'),
    staffName: 'Jane',
    resetUrl: 'https://app.example/staff/reset-password?token=abc',
    tokenId: 'tok-1',
    expiresInMinutes: 60,
  });

  it('uses the staff_password_reset kind', () => {
    expect(message.kind).toBe('staff_password_reset');
  });

  it('uses the staff subject', () => {
    expect(message.subject).toBe('Reset your HYROX staff password');
  });

  it('derives the idempotency key from the token id', () => {
    expect(message.idempotencyKey).toBe('staff-password-reset:tok-1');
  });

  it('puts the link and the expiry in the body', () => {
    expect(message.text).toContain('https://app.example/staff/reset-password?token=abc');
    expect(message.text).toContain('60 minutes');
  });
});
