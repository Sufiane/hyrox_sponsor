import type { NormalizedEmail } from '../common/email';
import type { AuctionId, DisputeId } from '../common/ids';
import type { Cents } from '../common/money';
import { composeMessage } from '../notifications/compose-message';
import { formatAmount, zoneLabel } from '../notifications/message-format';
import type { OutboundMessage } from '../notifications/notifier';

export type DisputeMessageContext = {
  disputeId: DisputeId;
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  bidderEmail: NormalizedEmail | null;
  athleteEmail: NormalizedEmail;
  athleteName: string;
  webBaseUrl: string;
};

export type DisputeResolvedContext = DisputeMessageContext & {
  amountCents: Cents | null;
  resolutionNotes: string | null;
};

export type DisputeDecision = 'REFUND' | 'UPHELD';

export function disputeRaisedMessages(context: DisputeMessageContext): OutboundMessage[] {
  const zone = zoneLabel(context.zone);
  const athlete = composeMessage({
    kind: 'dispute_raised_athlete',
    to: context.athleteEmail,
    subject: `Dispute opened: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.disputeId}:dispute_raised_athlete`,
    content: {
      heading: 'A dispute was opened',
      paragraphs: [
        `The sponsor of your ${zone} spot at ${context.raceName} opened a dispute. Our team will review it and you will be notified of the outcome. Your payout is on hold until then.`,
      ],
      cta: { label: 'View your account', url: `${context.webBaseUrl}/account/proofs` },
      reference: context.auctionId,
    },
  });

  if (context.bidderEmail === null) {
    return [athlete];
  }

  const bidder = composeMessage({
    kind: 'dispute_raised_bidder',
    to: context.bidderEmail,
    subject: `Dispute received: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.disputeId}:dispute_raised_bidder`,
    content: {
      heading: 'We received your dispute',
      paragraphs: [
        `Your dispute for the ${zone} spot at ${context.raceName} is open. Our team will review it and email you the outcome.`,
      ],
      cta: { label: 'View your bids', url: `${context.webBaseUrl}/bidder/bids` },
      reference: context.auctionId,
    },
  });

  return [bidder, athlete];
}

export function disputeResolvedMessages(context: DisputeResolvedContext, decision: DisputeDecision): OutboundMessage[] {
  const zone = zoneLabel(context.zone);
  const refunded = decision === 'REFUND';
  const athlete = composeMessage({
    kind: 'dispute_resolved_athlete',
    to: context.athleteEmail,
    subject: `Dispute resolved: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.disputeId}:dispute_resolved_athlete`,
    content: {
      heading: 'Dispute resolved',
      paragraphs: [
        refunded
          ? `The dispute on your ${zone} spot at ${context.raceName} was resolved in the sponsor's favour and the sponsor was refunded. No payout will be made for this spot.`
          : `The dispute on your ${zone} spot at ${context.raceName} was resolved in your favour. The auction continues as normal.`,
      ],
      cta: { label: 'View your account', url: `${context.webBaseUrl}/account/proofs` },
      reference: context.auctionId,
    },
  });

  if (context.bidderEmail === null) {
    return [athlete];
  }

  const paragraphs = [
    refunded
      ? `Your dispute for the ${zone} spot at ${context.raceName} was upheld in your favour.${
          context.amountCents === null
            ? ''
            : ` ${formatAmount(context.amountCents)} is being refunded to your original payment method.`
        }`
      : `Your dispute for the ${zone} spot at ${context.raceName} was reviewed and not upheld. No refund will be issued.`,
  ];

  if (!refunded && context.resolutionNotes !== null) {
    paragraphs.push(`Notes: ${context.resolutionNotes}`);
  }

  const bidder = composeMessage({
    kind: 'dispute_resolved_bidder',
    to: context.bidderEmail,
    subject: `Dispute resolved: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.disputeId}:dispute_resolved_bidder`,
    content: {
      heading: 'Your dispute was resolved',
      paragraphs,
      cta: { label: 'View your bids', url: `${context.webBaseUrl}/bidder/bids` },
      reference: context.auctionId,
    },
  });

  return [bidder, athlete];
}
