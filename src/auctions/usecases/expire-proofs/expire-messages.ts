import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { OutboundMessage } from '../../../notifications/notifier';

export type ProofDeadlineReminderContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  proofDeadlineAt: Date;
  webBaseUrl: string;
};

export type ProofExpiredRefundBidderContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  bidderEmail: NormalizedEmail;
  refundCents: Cents;
  feeCents: Cents;
};

export type ProofExpiredRefundAthleteContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  athleteEmail: NormalizedEmail;
  refundCents: Cents;
  feeCents: Cents;
  proofDeadlineAt: Date;
};

const ZONE_LABELS: Record<string, string> = {
  LEFT_PEC: 'left pec',
  RIGHT_PEC: 'right pec',
  UPPER_BACK: 'upper back',
  LOWER_BACK: 'lower back',
  LEFT_ARM: 'left arm',
  RIGHT_ARM: 'right arm',
  LEFT_THIGH: 'left thigh',
  RIGHT_THIGH: 'right thigh',
  ASS: 'glutes',
};

const CENTS_PER_DOLLAR = 100;

function zoneLabel(zone: string): string {
  return ZONE_LABELS[zone] ?? zone.toLowerCase().replaceAll('_', ' ');
}

function formatAmount(amountCents: Cents): string {
  return `$${(amountCents / CENTS_PER_DOLLAR).toFixed(2)}`;
}

export function proofDeadlineReminderMessage(context: ProofDeadlineReminderContext): OutboundMessage {
  const zone = zoneLabel(context.zone);
  const paragraphs = [
    `Your proof for the ${zone} spot at ${context.raceName} is due in 12 hours, by ${context.proofDeadlineAt.toISOString()}.`,
    `Submit your proof before the deadline so the sponsorship is approved. If no proof is received by the deadline, the bidder is refunded minus a processing fee and a strike is recorded.`,
    `Submit your proof here: ${context.webBaseUrl}/account/proofs`,
  ];

  return {
    kind: 'proof_deadline_reminder_athlete',
    to: context.athleteEmail,
    subject: `Proof due in 12 hours: ${zone} at ${context.raceName}`,
    text: [...paragraphs, `Reference: ${context.auctionId}`].join('\n\n'),
    idempotencyKey: `${context.auctionId}:proof_deadline_reminder_athlete`,
  };
}

export function proofExpiredRefundBidderMessage(context: ProofExpiredRefundBidderContext): OutboundMessage {
  const zone = zoneLabel(context.zone);
  const paragraphs = [
    `Your ${zone} sponsorship at ${context.raceName} was refunded because no proof was received by the deadline.`,
    `Refund: ${formatAmount(context.refundCents)}. Processing fee retained: ${formatAmount(context.feeCents)}.`,
    `The refund will appear on your card within a few business days. Questions? Contact support.`,
  ];

  return {
    kind: 'proof_expired_refund_bidder',
    to: context.bidderEmail,
    subject: 'Your sponsorship payment was refunded',
    text: [...paragraphs, `Reference: ${context.auctionId}`].join('\n\n'),
    idempotencyKey: `${context.auctionId}:proof_expired_refund_bidder`,
  };
}

export function proofExpiredRefundAthleteMessage(context: ProofExpiredRefundAthleteContext): OutboundMessage {
  const zone = zoneLabel(context.zone);
  const paragraphs = [
    `The ${zone} sponsorship at ${context.raceName} was refunded because no proof was received by the deadline ${context.proofDeadlineAt.toISOString()}.`,
    `Refund: ${formatAmount(context.refundCents)}. Processing fee retained: ${formatAmount(context.feeCents)}.`,
    `A strike has been recorded on your account.`,
  ];

  return {
    kind: 'proof_expired_refund_athlete',
    to: context.athleteEmail,
    subject: 'Sponsorship refunded: proof not received',
    text: [...paragraphs, `Reference: ${context.auctionId}`].join('\n\n'),
    idempotencyKey: `${context.auctionId}:proof_expired_refund_athlete`,
  };
}
