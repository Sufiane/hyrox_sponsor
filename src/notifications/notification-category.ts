import type { NotificationKind } from './notifier';

export type NotificationCategory = 'OUTBID' | 'REMINDERS';

const NOTIFICATION_CATEGORY: Record<NotificationKind, NotificationCategory | null> = {
  settlement_paid_bidder: null,
  settlement_paid_athlete: null,
  settlement_failed_bidder: null,
  settlement_failed_athlete: null,
  settlement_action_required_bidder: null,
  settlement_fallback_paid_bidder: null,
  settlement_fallback_failed_bidder: null,
  bidder_recovery_link: null,
  athlete_email_verification: null,
  athlete_password_reset: null,
  staff_password_reset: null,
  athlete_signup_duplicate_notice: null,
  payout_sent_athlete: null,
  proof_deadline_reminder_athlete: 'REMINDERS',
  proof_expired_refund_bidder: null,
  proof_expired_refund_athlete: null,
  auction_waiting_for_payouts: 'REMINDERS',
  payout_setup_reminder: 'REMINDERS',
  payout_setup_nudge: 'REMINDERS',
  athlete_banned: null,
  proof_approved_athlete: null,
  proof_approved_bidder: null,
  proof_rejected_athlete: null,
  bid_outbid_bidder: 'OUTBID',
  dispute_raised_bidder: null,
  dispute_raised_athlete: null,
  dispute_resolved_bidder: null,
  dispute_resolved_athlete: null,
};

export function categoryOf(kind: NotificationKind): NotificationCategory | null {
  return NOTIFICATION_CATEGORY[kind];
}
