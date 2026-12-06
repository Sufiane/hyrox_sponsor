import type { NormalizedEmail } from '../common/email';
import type { OutboundMessage } from '../notifications/notifier';

export function emailVerificationMessage(input: {
  to: NormalizedEmail;
  athleteName: string;
  verifyUrl: string;
  tokenId: string;
}): OutboundMessage {
  return {
    kind: 'athlete_email_verification',
    to: input.to,
    subject: 'Verify your HYROX email',
    text: `Hi ${input.athleteName},\n\nVerify your email address to activate your HYROX account:\n${input.verifyUrl}\n\nIf you did not sign up, you can ignore this email.`,
    idempotencyKey: `verify-email:${input.tokenId}`,
  };
}

export function duplicateSignupNoticeMessage(input: {
  to: NormalizedEmail;
  loginUrl: string;
  keySuffix: string;
}): OutboundMessage {
  return {
    kind: 'athlete_signup_duplicate_notice',
    to: input.to,
    subject: 'Someone tried to sign up with your email',
    text: `Someone tried to register an account with this email address.\nIf that was you, sign in here: ${input.loginUrl}\nIf it was not you, you can ignore this email.`,
    idempotencyKey: `signup-dup:${input.keySuffix}`,
  };
}
