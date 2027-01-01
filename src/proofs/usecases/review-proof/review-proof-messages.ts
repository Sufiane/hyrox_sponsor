import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId } from '../../../common/ids';
import type { IanaTimezone } from '../../../common/iana-timezone';
import { composeMessage } from '../../../notifications/compose-message';
import { formatDateTime, zoneLabel } from '../../../notifications/message-format';
import type { OutboundMessage } from '../../../notifications/notifier';

export type ReviewProofMessageContext = {
  auctionId: AuctionId;
  zone: string;
  raceName: string;
  athleteName: string;
  athleteEmail: NormalizedEmail;
  bidderEmail: NormalizedEmail | null;
  webBaseUrl: string;
  reason?: string;
  proofDeadlineAt: Date | null;
  raceTimezone: IanaTimezone;
};

export function proofApprovedMessages(context: ReviewProofMessageContext): OutboundMessage[] {
  const zone = zoneLabel(context.zone);
  const athlete = composeMessage({
    kind: 'proof_approved_athlete',
    to: context.athleteEmail,
    subject: `Proof approved: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.auctionId}:proof_approved_athlete`,
    content: {
      heading: 'Proof approved',
      paragraphs: [
        `Your proof for the ${zone} spot at ${context.raceName} was approved. Your payout will be processed automatically.`,
      ],
      cta: { label: 'View proofs', url: `${context.webBaseUrl}/account/proofs` },
      reference: context.auctionId,
    },
  });

  if (context.bidderEmail === null) {
    return [athlete];
  }

  const bidder = composeMessage({
    kind: 'proof_approved_bidder',
    to: context.bidderEmail,
    subject: `Your sponsor proof is approved: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.auctionId}:proof_approved_bidder`,
    content: {
      heading: 'Your sponsor proof is approved',
      paragraphs: [
        `${context.athleteName} carried your logo at ${context.raceName}. The proof was reviewed and approved. If something looks wrong you can open a dispute from your bids page.`,
      ],
      cta: { label: 'View your bids', url: `${context.webBaseUrl}/bidder/bids` },
      reference: context.auctionId,
    },
  });

  return [athlete, bidder];
}

export function proofRejectedMessage(context: ReviewProofMessageContext, reviewedAt: Date): OutboundMessage {
  const zone = zoneLabel(context.zone);
  const paragraphs = ['Your proof was rejected.'];

  if (context.reason !== undefined) {
    paragraphs.push(`Reason: ${context.reason}`);
  }

  if (context.proofDeadlineAt !== null) {
    paragraphs.push(`Submit a new proof before ${formatDateTime(context.proofDeadlineAt, context.raceTimezone)}.`);
  }

  return composeMessage({
    kind: 'proof_rejected_athlete',
    to: context.athleteEmail,
    subject: `Proof rejected: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.auctionId}:${reviewedAt.getTime()}:proof_rejected_athlete`,
    content: {
      heading: 'Proof rejected',
      paragraphs,
      cta: { label: 'Submit new proof', url: `${context.webBaseUrl}/account/proofs` },
      reference: context.auctionId,
    },
  });
}
