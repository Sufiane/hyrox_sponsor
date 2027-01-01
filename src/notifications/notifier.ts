import type { NormalizedEmail } from '../common/email';

export type NotificationKind =
  | 'settlement_paid_bidder'
  | 'settlement_paid_athlete'
  | 'settlement_failed_bidder'
  | 'settlement_failed_athlete'
  | 'settlement_action_required_bidder'
  | 'settlement_fallback_paid_bidder'
  | 'settlement_fallback_failed_bidder'
  | 'bidder_recovery_link'
  | 'athlete_email_verification'
  | 'athlete_password_reset'
  | 'staff_password_reset'
  | 'athlete_signup_duplicate_notice'
  | 'payout_sent_athlete'
  | 'proof_deadline_reminder_athlete'
  | 'proof_expired_refund_bidder'
  | 'proof_expired_refund_athlete'
  | 'auction_waiting_for_payouts'
  | 'payout_setup_reminder'
  | 'payout_setup_nudge'
  | 'athlete_banned'
  | 'proof_approved_athlete'
  | 'proof_approved_bidder'
  | 'proof_rejected_athlete'
  | 'bid_outbid_bidder'
  | 'dispute_raised_bidder'
  | 'dispute_raised_athlete'
  | 'dispute_resolved_bidder'
  | 'dispute_resolved_athlete';

export type OutboundMessage = {
  kind: NotificationKind;
  to: NormalizedEmail;
  subject: string;
  text: string;
  html?: string;
  idempotencyKey: string;
};

export abstract class Notifier {
  abstract send(message: OutboundMessage): Promise<void>;
}
