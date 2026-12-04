import type { NormalizedEmail } from '../common/email';

export type NotificationKind =
  | 'settlement_paid_bidder'
  | 'settlement_paid_athlete'
  | 'settlement_failed_bidder'
  | 'settlement_failed_athlete'
  | 'settlement_fallback_paid_bidder'
  | 'settlement_fallback_failed_bidder';

export type OutboundMessage = {
  kind: NotificationKind;
  to: NormalizedEmail;
  subject: string;
  text: string;
  idempotencyKey: string;
};

export abstract class Notifier {
  abstract send(message: OutboundMessage): Promise<void>;
}
