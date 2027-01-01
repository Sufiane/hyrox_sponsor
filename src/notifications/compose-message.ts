import type { NormalizedEmail } from '../common/email';
import { renderEmail, type EmailContent } from './email-template';
import type { NotificationKind, OutboundMessage } from './notifier';

export function composeMessage(input: {
  kind: NotificationKind;
  to: NormalizedEmail;
  subject: string;
  idempotencyKey: string;
  content: EmailContent;
}): OutboundMessage {
  const { content, ...envelope } = input;

  return { ...envelope, ...renderEmail(content) };
}
