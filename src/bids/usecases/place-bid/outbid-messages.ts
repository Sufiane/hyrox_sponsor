import type { NormalizedEmail } from '../../../common/email';
import type { AuctionId, BidId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import { composeMessage } from '../../../notifications/compose-message';
import { formatAmount, zoneLabel } from '../../../notifications/message-format';
import type { OutboundMessage } from '../../../notifications/notifier';

export type OutbidContext = {
  auctionId: AuctionId;
  outbidBidId: BidId;
  zone: string;
  raceName: string;
  bidderEmail: NormalizedEmail;
  newLeadingCents: Cents;
  webBaseUrl: string;
};

export function outbidMessage(context: OutbidContext): OutboundMessage {
  const zone = zoneLabel(context.zone);

  return composeMessage({
    kind: 'bid_outbid_bidder',
    to: context.bidderEmail,
    subject: `You have been outbid: ${zone} at ${context.raceName}`,
    idempotencyKey: `${context.outbidBidId}:bid_outbid_bidder`,
    content: {
      heading: 'You have been outbid',
      paragraphs: [
        `Another bidder now leads the ${zone} spot at ${context.raceName} with ${formatAmount(context.newLeadingCents)}. Your card hold was released. Bid again to take the lead back.`,
      ],
      cta: { label: 'View auction', url: `${context.webBaseUrl}/auctions/${context.auctionId}` },
      reference: context.auctionId,
      preferencesUrl: `${context.webBaseUrl}/bidder/notifications`,
    },
  });
}
