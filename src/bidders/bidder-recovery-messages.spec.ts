import { normalizeEmail } from '../common/email';
import { bidderRecoveryMessage } from './bidder-recovery-messages';

describe('bidderRecoveryMessage', () => {
  const message = bidderRecoveryMessage({
    to: normalizeEmail('Sponsor@example.com'),
    recoveryUrl: 'https://app.example.com/bidder/recover?token=abc',
    tokenId: 'token-1',
    ttlMinutes: 15,
  });

  it('uses the bidder_recovery_link kind', () => {
    expect(message.kind).toBe('bidder_recovery_link');
  });

  it('addresses the bidder', () => {
    expect(message.to).toBe('sponsor@example.com');
  });

  it('keys idempotency on the token row', () => {
    expect(message.idempotencyKey).toBe('bidder-recovery:token-1');
  });

  it('uses the sign-in subject', () => {
    expect(message.subject).toBe('Your HYROX bidding sign-in link');
  });

  it('carries the link and the lifetime', () => {
    expect(message.text).toContain('https://app.example.com/bidder/recover?token=abc');
    expect(message.text).toContain('15 minutes');
  });

  it('tells the reader to ignore an unrequested email', () => {
    expect(message.text).toContain('ignore');
  });

  it('mentions no card or amount', () => {
    expect(message.text).not.toMatch(/card|\$/i);
  });
});
