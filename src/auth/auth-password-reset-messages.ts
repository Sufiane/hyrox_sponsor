import type { NormalizedEmail } from '../common/email';
import type { OutboundMessage } from '../notifications/notifier';

export function passwordResetMessage(input: {
  to: NormalizedEmail;
  athleteName: string;
  resetUrl: string;
  tokenId: string;
  expiresInMinutes: number;
}): OutboundMessage {
  return {
    kind: 'athlete_password_reset',
    to: input.to,
    subject: 'Reset your HYROX password',
    text: `Hi ${input.athleteName},\n\nSet a new password for your HYROX account:\n${input.resetUrl}\n\nThis link expires in ${input.expiresInMinutes} minutes and can be used once. If you did not ask for this, you can ignore this email.`,
    idempotencyKey: `password-reset:${input.tokenId}`,
  };
}
