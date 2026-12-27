import type { BidderId, BidId } from '../common/ids';

type OrdinalBid = { id: BidId; bidderId: BidderId; placedAt: Date };

export function bidderLabel(ordinal: number): string {
  return `Bidder #${ordinal}`;
}

export function assignBidderOrdinals(bids: readonly OrdinalBid[]): Map<BidderId, number> {
  const ordered = [...bids].sort((left, right) => {
    const byTime = left.placedAt.getTime() - right.placedAt.getTime();

    if (byTime !== 0) {
      return byTime;
    }

    return left.id < right.id ? -1 : 1;
  });
  const ordinals = new Map<BidderId, number>();

  for (const bid of ordered) {
    if (!ordinals.has(bid.bidderId)) {
      ordinals.set(bid.bidderId, ordinals.size + 1);
    }
  }

  return ordinals;
}
