import type { BidderStanding } from '@hyrox-sponsor/shared/bidder-portal';
import type { AuctionOutcome, AuctionStatus } from '@prisma/client';
import type { PortalBidStatus } from './bidder-portal-record';

export function deriveStanding(
  bidStatus: PortalBidStatus,
  auctionStatus: AuctionStatus,
  outcome: AuctionOutcome,
): BidderStanding {
  switch (bidStatus) {
    case 'LEADING':
      return auctionStatus === 'CLOSED' ? 'pending_result' : 'leading';
    case 'OUTBID':
      return 'outbid';
    case 'WON':
      return outcome === 'REFUNDED' || outcome === 'FORFEITED_FEE' ? 'refunded' : 'won';
    case 'LOST':
      return 'lost';
    case 'PAYMENT_FAILED':
      return 'payment_failed';
  }
}
