import type { NormalizedEmail } from '../../../common/email';
import type { Cents } from '../../../common/money';
import type { NotificationKind, OutboundMessage } from '../../../notifications/notifier';
import type { NotificationContext } from './notification-context';

export type SettlementOutcome = 'paid' | 'payment_failed' | 'handed_over';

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

function formatDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone }).format(date);
}

function formatDeadline(context: NotificationContext): string {
  if (context.proofDeadlineAt === null) {
    return 'the proof deadline';
  }

  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: context.raceTimezone,
  }).format(context.proofDeadlineAt);
}

function build(
  context: NotificationContext,
  kind: NotificationKind,
  to: NormalizedEmail,
  subject: string,
  paragraphs: string[],
): OutboundMessage {
  return {
    kind,
    to,
    subject,
    text: [...paragraphs, `Reference: ${context.auctionId}`].join('\n\n'),
    idempotencyKey: `${context.auctionId}:${context.bidId}:${kind}`,
  };
}

function athletePaidMessage(context: NotificationContext): OutboundMessage {
  const zone = zoneLabel(context.zone);
  const raceDay = formatDay(context.raceDate, context.raceTimezone);

  return build(
    context,
    'settlement_paid_athlete',
    context.athlete.email,
    `You have a sponsor: ${zone} at ${context.raceName}`,
    [
      `A sponsor has paid for your ${zone} spot at ${context.raceName} on ${raceDay}.`,
      `Next step: carry the sponsor's logo in the race and submit your proof by ${formatDeadline(context)}.`,
    ],
  );
}

function fallbackPaidBidderMessage(context: NotificationContext): OutboundMessage {
  const zone = zoneLabel(context.zone);
  const raceDay = formatDay(context.raceDate, context.raceTimezone);
  const { name } = context.athlete;

  return build(
    context,
    'settlement_fallback_paid_bidder',
    context.bidderEmail,
    `Sponsorship awarded: ${zone} at ${context.raceName}`,
    [
      `The ${zone} sponsorship spot with ${name} at ${context.raceName} on ${raceDay} has been awarded to you because the original winning payment failed.`,
      `Your bid of ${formatAmount(context.amountCents)} was charged to your saved card, per the Terms you agreed to when bidding.`,
      `${name} will carry your logo at the race and must submit proof by ${formatDeadline(context)}.`,
    ],
  );
}

function fallbackFailedBidderMessage(context: NotificationContext, closingLine: string): OutboundMessage {
  const zone = zoneLabel(context.zone);

  return build(
    context,
    'settlement_fallback_failed_bidder',
    context.bidderEmail,
    `Payment not collected: ${zone} sponsorship at ${context.raceName}`,
    [
      `We tried to charge your bid of ${formatAmount(context.amountCents)} for the ${zone} sponsorship spot with ${context.athlete.name} at ${context.raceName} after the original winner's payment failed. Nothing was taken, and the spot has not been awarded to you.`,
      closingLine,
    ],
  );
}

function paidBidderMessage(context: NotificationContext): OutboundMessage {
  if (context.isFallback) {
    return fallbackPaidBidderMessage(context);
  }

  const zone = zoneLabel(context.zone);
  const raceDay = formatDay(context.raceDate, context.raceTimezone);
  const { name } = context.athlete;

  return build(
    context,
    'settlement_paid_bidder',
    context.bidderEmail,
    `Payment received: ${zone} sponsorship at ${context.raceName}`,
    [
      `We received your payment of ${formatAmount(context.amountCents)} for the ${zone} sponsorship spot with ${name} at ${context.raceName} on ${raceDay}.`,
      `${name} will carry your logo at the race and must submit proof by ${formatDeadline(context)}.`,
    ],
  );
}

function paidMessages(context: NotificationContext): OutboundMessage[] {
  return [paidBidderMessage(context), athletePaidMessage(context)];
}

function failedBidderMessage(context: NotificationContext, closingLine: string): OutboundMessage {
  const zone = zoneLabel(context.zone);

  return build(
    context,
    'settlement_failed_bidder',
    context.bidderEmail,
    `Payment failed: ${zone} sponsorship at ${context.raceName}`,
    [
      `You won the ${zone} sponsorship spot with ${context.athlete.name} at ${context.raceName}, but we could not collect the payment of ${formatAmount(context.amountCents)}. No payment was taken, and the spot has not been awarded to you.`,
      closingLine,
    ],
  );
}

function athleteMessage(context: NotificationContext): OutboundMessage {
  const zone = zoneLabel(context.zone);

  return build(
    context,
    'settlement_failed_athlete',
    context.athlete.email,
    `Sponsorship spot not sold: ${zone} at ${context.raceName}`,
    [
      `The winning bid for your ${zone} spot at ${context.raceName} could not be paid, so this spot is not sponsored for this race. You do not need to do anything.`,
    ],
  );
}

function failedPayerMessage(context: NotificationContext, closingLine: string): OutboundMessage {
  return context.isFallback
    ? fallbackFailedBidderMessage(context, closingLine)
    : failedBidderMessage(context, closingLine);
}

export function settlementMessages(outcome: SettlementOutcome, context: NotificationContext): OutboundMessage[] {
  if (outcome === 'paid') {
    return paidMessages(context);
  }

  if (outcome === 'handed_over') {
    return [failedPayerMessage(context, 'The spot may be offered to another bidder.')];
  }

  return [failedPayerMessage(context, 'No action is needed.'), athleteMessage(context)];
}
