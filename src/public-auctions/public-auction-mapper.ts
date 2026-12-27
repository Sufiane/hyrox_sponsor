import { minimumNextBidCents } from '../bids/bid-increment';
import type { Cents } from '../common/money';
import { zoneStateOf } from '../public-athletes/zone-state';
import { displayName } from '../public-results/display-name';
import type { AuctionRecord, StandingBid } from './dto/public-auction-record';
import type { PublicAuctionSummary } from './dto/public-auction-response';

const STANDING_STATUS_BY_AUCTION_STATUS = { OPEN: 'LEADING', CLOSED: 'WON' } as const;

function highestBid(bids: StandingBid[]): StandingBid | null {
  let best: StandingBid | null = null;

  for (const bid of bids) {
    if (best == null || bid.amountCents > best.amountCents) {
      best = bid;
    }
  }

  return best;
}

function isBiddable(record: AuctionRecord, now: Date): boolean {
  return record.status === 'OPEN' && record.closeAt > now;
}

export function publicStandingBid(record: AuctionRecord): StandingBid | null {
  if (record.status === 'SCHEDULED') {
    return null;
  }

  const wanted = STANDING_STATUS_BY_AUCTION_STATUS[record.status];
  const candidate = highestBid(record.standingBids.filter((bid) => bid.status === wanted));

  if (candidate == null) {
    return null;
  }

  const state = zoneStateOf({
    auctionId: record.id,
    zone: record.zone,
    status: record.status,
    outcome: record.outcome,
    hasLeader: true,
  });

  if (record.status === 'CLOSED' && state === 'available') {
    return null;
  }

  return candidate;
}

export function toSummary(record: AuctionRecord, bidCount: number, now: Date): PublicAuctionSummary {
  const standing = publicStandingBid(record);
  const leaderAmount: Cents | null = standing == null ? null : standing.amountCents;

  return {
    id: record.id,
    zone: record.zone,
    state: zoneStateOf({
      auctionId: record.id,
      zone: record.zone,
      status: record.status,
      outcome: record.outcome,
      hasLeader: standing != null,
    }),
    status: record.status,
    openAt: record.openAt,
    closeAt: record.closeAt,
    floorPriceCents: record.floorPriceCents,
    currentBidCents: leaderAmount,
    bidCount,
    minNextBidCents: isBiddable(record, now) ? minimumNextBidCents(leaderAmount, record.floorPriceCents) : null,
    athlete: {
      id: record.athlete.id,
      displayName: displayName(record.athlete.name),
      country: record.athlete.country,
    },
    race: record.race,
  };
}
