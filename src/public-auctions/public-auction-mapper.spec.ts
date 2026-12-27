import { athleteId, auctionId, bidId, raceId } from '../common/ids';
import { cents, type Cents } from '../common/money';
import { minimumNextBidCents } from '../bids/bid-increment';
import { zoneStateOf } from '../public-athletes/zone-state';
import type { AuctionRecord, StandingBid } from './dto/public-auction-record';
import { publicStandingBid, toSummary } from './public-auction-mapper';

const now = new Date('2026-12-01T12:00:00Z');
const future = new Date('2026-12-01T13:00:00Z');

function standing(amount: number, status: StandingBid['status'] = 'LEADING', id = 'bid-1'): StandingBid {
  return { id: bidId(id), amountCents: cents(amount), status };
}

function record(overrides: Partial<AuctionRecord> = {}): AuctionRecord {
  return {
    id: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    status: 'OPEN',
    outcome: 'PENDING',
    openAt: new Date('2026-11-30T12:00:00Z'),
    closeAt: future,
    floorPriceCents: cents(2_000),
    standingBids: [],
    athlete: { id: athleteId('athlete-1'), name: 'Sam Kowalski', country: null },
    race: {
      id: raceId('race-1'),
      name: 'Hyrox Chicago',
      location: 'Chicago',
      date: new Date('2027-01-01T10:00:00Z'),
      timezone: 'America/Chicago',
      division: 'SINGLE_OPEN_MEN',
    },
    ...overrides,
  };
}

describe('publicStandingBid', () => {
  describe('when the auction is open', () => {
    it('returns the leading bid', () => {
      expect(publicStandingBid(record({ standingBids: [standing(3_000)] }))?.amountCents).toBe(3_000);
    });

    it('ignores a won bid', () => {
      expect(publicStandingBid(record({ standingBids: [standing(3_000, 'WON')] }))).toBeNull();
    });
  });

  describe('when the auction is closed and sold', () => {
    it('returns the won bid', () => {
      const sold = record({ status: 'CLOSED', outcome: 'AWAITING_PROOF', standingBids: [standing(3_000, 'WON')] });

      expect(publicStandingBid(sold)?.amountCents).toBe(3_000);
    });
  });

  describe('when the auction is closed with a stale leading bid and no won bid', () => {
    it('returns null', () => {
      const failed = record({ status: 'CLOSED', outcome: 'PAYMENT_FAILED', standingBids: [] });

      expect(publicStandingBid(failed)).toBeNull();
    });
  });

  describe('when the auction is closed but the outcome frees the zone', () => {
    it.each(['REFUNDED', 'FORFEITED_FEE', 'NO_SALE', 'PAYMENT_FAILED'] as const)('returns null for %s', (outcome) => {
      const freed = record({ status: 'CLOSED', outcome, standingBids: [standing(3_000, 'WON')] });

      expect(publicStandingBid(freed)).toBeNull();
    });
  });

  describe('when the auction is scheduled', () => {
    it('returns null', () => {
      expect(publicStandingBid(record({ status: 'SCHEDULED', standingBids: [standing(3_000)] }))).toBeNull();
    });
  });

  describe('when several bids stand', () => {
    it('returns the highest', () => {
      const leader = publicStandingBid(
        record({ standingBids: [standing(3_000, 'LEADING', 'a'), standing(4_000, 'LEADING', 'b')] }),
      );

      expect(leader?.id).toBe('b');
    });
  });
});

describe('toSummary', () => {
  describe('when the auction is open without bids', () => {
    it('quotes the floor as the minimum next bid', () => {
      const summary = toSummary(record(), 0, now);

      expect(summary.currentBidCents).toBeNull();
      expect(summary.minNextBidCents).toBe(2_000);
      expect(summary.state).toBe('available');
    });
  });

  describe('when the leader is below the threshold', () => {
    it('adds the flat increment', () => {
      const summary = toSummary(record({ standingBids: [standing(9_000)] }), 3, now);

      expect(summary.currentBidCents).toBe(9_000);
      expect(summary.minNextBidCents).toBe(minimumNextBidCents(9_000 as Cents, cents(2_000)));
      expect(summary.minNextBidCents).toBe(9_500);
      expect(summary.bidCount).toBe(3);
      expect(summary.state).toBe('held');
    });
  });

  describe('when the leader is at the threshold', () => {
    it('adds the percentage increment', () => {
      const summary = toSummary(record({ standingBids: [standing(10_000)] }), 1, now);

      expect(summary.minNextBidCents).toBe(minimumNextBidCents(10_000 as Cents, cents(2_000)));
      expect(summary.minNextBidCents).toBe(10_500);
    });
  });

  describe('when the auction is scheduled', () => {
    it('has no minimum next bid', () => {
      expect(toSummary(record({ status: 'SCHEDULED' }), 0, now).minNextBidCents).toBeNull();
    });
  });

  describe('when the auction is closed', () => {
    it('has no minimum next bid', () => {
      expect(toSummary(record({ status: 'CLOSED' }), 0, now).minNextBidCents).toBeNull();
    });
  });

  describe('when closeAt equals now', () => {
    it('has no minimum next bid', () => {
      expect(toSummary(record({ closeAt: now }), 0, now).minNextBidCents).toBeNull();
    });
  });

  describe('when closeAt has passed but the status is still open', () => {
    it('has no minimum next bid', () => {
      expect(toSummary(record({ closeAt: new Date('2026-12-01T11:00:00Z') }), 0, now).minNextBidCents).toBeNull();
    });
  });

  describe('when the auction closed sold', () => {
    it('exposes the final price and the sponsored state', () => {
      const sold = record({ status: 'CLOSED', outcome: 'COMPLETED', standingBids: [standing(7_000, 'WON')] });
      const summary = toSummary(sold, 4, now);

      expect(summary.currentBidCents).toBe(7_000);
      expect(summary.state).toBe(
        zoneStateOf({ auctionId: sold.id, zone: sold.zone, status: 'CLOSED', outcome: 'COMPLETED', hasLeader: true }),
      );
      expect(summary.state).toBe('sponsored');
    });
  });

  describe('when the auction closed without a sale', () => {
    it('exposes no price and an available state', () => {
      const summary = toSummary(record({ status: 'CLOSED', outcome: 'PAYMENT_FAILED' }), 2, now);

      expect(summary.currentBidCents).toBeNull();
      expect(summary.state).toBe('available');
    });
  });

  describe('when mapping athlete and race', () => {
    it('masks the athlete name', () => {
      const summary = toSummary(record(), 0, now);

      expect(summary.athlete).toEqual({ id: 'athlete-1', displayName: 'Sam K.', country: null });
      expect(summary.race.name).toBe('Hyrox Chicago');
    });
  });
});
