import type { NormalizedEmail } from '../common/email';
import type { OutboundMessage } from '../notifications/notifier';

export function staffPasswordResetMessage(input: {
  to: NormalizedEmail;
  staffName: string;
  resetUrl: string;
  tokenId: string;
  expiresInMinutes: number;
}): OutboundMessage {
  return {
    kind: 'staff_password_reset',
    to: input.to,
    subject: 'Reset your HYROX staff password',
    text: `Hi ${input.staffName},\n\nSet a new password for your HYROX staff account:\n${input.resetUrl}\n\nThis link expires in ${input.expiresInMinutes} minutes and can be used once. If you did not ask for this, you can ignore this email.`,
    idempotencyKey: `staff-password-reset:${input.tokenId}`,
  };
}
