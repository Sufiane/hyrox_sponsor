import {
  BIDDER_BID_LIST_LIMIT,
  type BidderBidItemJson,
  type BidderBidListJson,
  type BidderDisputeState,
  type BidderProofState,
} from '@hyrox-sponsor/shared/bidder-portal';
import type { DisputeStatus, ProofReviewStatus } from '@prisma/client';
import { displayName } from '../public-results/display-name';
import type { BidderAuctionRecord, PortalBid } from './bidder-portal-record';
import { deriveStanding } from './bidder-standing';

const PROOF_STATES: Record<ProofReviewStatus, BidderProofState> = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
};

const DISPUTE_STATES: Record<DisputeStatus, BidderDisputeState> = {
  OPEN: 'disputed',
  ARBITRATION: 'under_arbitration',
  RESOLVED_REFUND: 'resolved_refunded',
  RESOLVED_UPHELD: 'resolved_upheld',
};

export function collapseBids(bids: readonly PortalBid[]): PortalBid | null {
  let best: PortalBid | null = null;

  for (const bid of bids) {
    if (
      best === null ||
      bid.amountCents > best.amountCents ||
      (bid.amountCents === best.amountCents && bid.placedAt.getTime() > best.placedAt.getTime())
    ) {
      best = bid;
    }
  }

  return best;
}

export function toProofState(status: ProofReviewStatus | null): BidderProofState {
  if (status === null) {
    return 'none';
  }

  return PROOF_STATES[status];
}

export function toDisputeState(status: DisputeStatus): BidderDisputeState {
  return DISPUTE_STATES[status];
}

export function toBidderBidItem(record: BidderAuctionRecord): BidderBidItemJson | null {
  const mine = collapseBids(record.myBids);

  if (mine === null) {
    return null;
  }

  const standing = deriveStanding(mine.status, record.status, record.outcome);
  const isWinner = standing === 'won' || standing === 'refunded';

  return {
    auctionId: record.auctionId,
    zone: record.zone,
    auctionStatus: record.status,
    closeAt: record.closeAt.toISOString(),
    athlete: { id: record.athlete.id, displayName: displayName(record.athlete.name) },
    race: { id: record.race.id, name: record.race.name, date: record.race.date.toISOString() },
    myBidCents: mine.amountCents,
    currentBidCents: record.standingAmountCents,
    standing,
    proofState: isWinner ? toProofState(record.proofReviewStatus) : null,
    disputeState: isWinner && record.latestDisputeStatus !== null ? toDisputeState(record.latestDisputeStatus) : null,
  };
}

function byCloseAtDescending(left: BidderAuctionRecord, right: BidderAuctionRecord): number {
  const byTime = right.closeAt.getTime() - left.closeAt.getTime();

  if (byTime !== 0) {
    return byTime;
  }

  return left.auctionId < right.auctionId ? 1 : -1;
}

export function toBidderBidList(records: readonly BidderAuctionRecord[], serverNow: Date): BidderBidListJson {
  const ordered = [...records].sort(byCloseAtDescending);
  const items: BidderBidItemJson[] = [];

  for (const record of ordered.slice(0, BIDDER_BID_LIST_LIMIT)) {
    const item = toBidderBidItem(record);

    if (item !== null) {
      items.push(item);
    }
  }

  return { items, truncated: ordered.length > BIDDER_BID_LIST_LIMIT, serverNow: serverNow.toISOString() };
}
