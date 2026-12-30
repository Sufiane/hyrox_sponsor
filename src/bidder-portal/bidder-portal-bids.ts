import type { BidStatus } from '@prisma/client';
import { bidId, type BidderId } from '../common/ids';
import { cents, type Cents } from '../common/money';
import type { PortalBid, PortalBidStatus } from './bidder-portal-record';

export const BID_SELECT = { id: true, bidderId: true, amountCents: true, placedAt: true, status: true } as const;

export type BidRow = { id: string; bidderId: string; amountCents: number; placedAt: Date; status: BidStatus };

export function bidsFilter(bidder: BidderId): {
  OR: ({ bidderId: BidderId; status: { not: 'WITHDRAWN' } } | { status: { in: ['LEADING', 'WON'] } })[];
} {
  return { OR: [{ bidderId: bidder, status: { not: 'WITHDRAWN' } }, { status: { in: ['LEADING', 'WON'] } }] };
}

function isPortalStatus(status: BidStatus): status is PortalBidStatus {
  return status !== 'WITHDRAWN';
}

export function collectBids(
  rows: readonly BidRow[],
  bidder: BidderId,
): { myBids: PortalBid[]; standingAmountCents: Cents | null } {
  const myBids: PortalBid[] = [];
  let standingAmount: number | null = null;

  for (const bid of rows) {
    if (bid.bidderId === bidder && isPortalStatus(bid.status)) {
      myBids.push({
        id: bidId(bid.id),
        amountCents: cents(bid.amountCents),
        placedAt: bid.placedAt,
        status: bid.status,
      });
    }

    if (
      (bid.status === 'LEADING' || bid.status === 'WON') &&
      (standingAmount === null || bid.amountCents > standingAmount)
    ) {
      standingAmount = bid.amountCents;
    }
  }

  return { myBids, standingAmountCents: standingAmount === null ? null : cents(standingAmount) };
}
