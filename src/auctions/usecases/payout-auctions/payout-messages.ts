import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { OutboundMessage } from '../../../notifications/notifier';

export type PayoutMessageContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  grossAmountCents: Cents;
  commissionCents: Cents;
  payoutCents: Cents;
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

export function payoutSentMessage(context: PayoutMessageContext): OutboundMessage {
  const zone = zoneLabel(context.zone);
  const paragraphs = [
    `Your sponsorship payout for the ${zone} spot at ${context.raceName} is on its way.`,
    `Winning bid: ${formatAmount(context.grossAmountCents)}. Platform commission: ${formatAmount(context.commissionCents)}. Net to you: ${formatAmount(context.payoutCents)}.`,
    `The net amount will arrive in your Stripe Connect account within a few business days.`,
  ];

  return {
    kind: 'payout_sent_athlete',
    to: context.athleteEmail,
    subject: `Your sponsorship payout: ${zone} at ${context.raceName}`,
    text: [...paragraphs, `Reference: ${context.auctionId}`].join('\n\n'),
    idempotencyKey: `${context.auctionId}:payout_sent_athlete`,
  };
}
