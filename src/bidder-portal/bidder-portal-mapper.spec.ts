import { BIDDER_BID_LIST_LIMIT } from '@hyrox-sponsor/shared/bidder-portal';
import { athleteId, auctionId, bidId, raceId } from '../common/ids';
import { cents } from '../common/money';
import type { BidderAuctionRecord, PortalBid } from './bidder-portal-record';
import { collapseBids, toBidderBidItem, toBidderBidList, toDisputeState, toProofState } from './bidder-portal-mapper';

function bid(
  overrides: Partial<{ id: string; amount: number; placedAt: string; status: PortalBid['status'] }> = {},
): PortalBid {
  return {
    id: bidId(overrides.id ?? 'bid-1'),
    amountCents: cents(overrides.amount ?? 5_000),
    placedAt: new Date(overrides.placedAt ?? '2026-12-01T10:00:00Z'),
    status: overrides.status ?? 'LEADING',
  };
}

function record(overrides: Partial<BidderAuctionRecord> = {}): BidderAuctionRecord {
  return {
    auctionId: auctionId('auction-1'),
    zone: 'LEFT_PEC',
    status: 'OPEN',
    outcome: 'PENDING',
    closeAt: new Date('2026-12-30T10:00:00Z'),
    athlete: { id: athleteId('athlete-1'), name: 'Sam Kowalski' },
    race: { id: raceId('race-1'), name: 'Hyrox Chicago', date: new Date('2027-01-01T10:00:00Z') },
    myBids: [bid()],
    standingAmountCents: cents(5_000),
    proofReviewStatus: null,
    latestDisputeStatus: null,
    ...overrides,
  };
}

describe('collapseBids', () => {
  describe('when the bidder has several bids', () => {
    it('picks the highest amount', () => {
      const high = bid({ id: 'high', amount: 9_000 });

      expect(collapseBids([bid({ id: 'low', amount: 6_000 }), high, bid({ id: 'mid', amount: 7_000 })])).toBe(high);
    });
  });

  describe('when two bids tie on amount', () => {
    it('picks the latest placed', () => {
      const later = bid({ id: 'later', amount: 6_000, placedAt: '2026-12-01T11:00:00Z' });
      const earlier = bid({ id: 'earlier', amount: 6_000, placedAt: '2026-12-01T10:00:00Z' });

      expect(collapseBids([later, earlier])).toBe(later);
      expect(collapseBids([earlier, later])).toBe(later);
    });
  });

  describe('when there are no bids', () => {
    it('returns null', () => {
      expect(collapseBids([])).toBeNull();
    });
  });
});

describe('toProofState', () => {
  it.each([
    [null, 'none'],
    ['PENDING', 'pending'],
    ['APPROVED', 'approved'],
    ['REJECTED', 'rejected'],
  ] as const)('maps %s to %s', (status, expected) => {
    expect(toProofState(status)).toBe(expected);
  });
});

describe('toDisputeState', () => {
  it.each([
    ['OPEN', 'disputed'],
    ['ARBITRATION', 'under_arbitration'],
    ['RESOLVED_REFUND', 'resolved_refunded'],
    ['RESOLVED_UPHELD', 'resolved_upheld'],
  ] as const)('maps %s to %s', (status, expected) => {
    expect(toDisputeState(status)).toBe(expected);
  });
});

describe('toBidderBidItem', () => {
  describe('when the bidder is leading', () => {
    it('maps the public fields and leaves proof and dispute null', () => {
      expect(toBidderBidItem(record())).toEqual({
        auctionId: 'auction-1',
        zone: 'LEFT_PEC',
        auctionStatus: 'OPEN',
        closeAt: '2026-12-30T10:00:00.000Z',
        athlete: { id: 'athlete-1', displayName: 'Sam K.' },
        race: { id: 'race-1', name: 'Hyrox Chicago', date: '2027-01-01T10:00:00.000Z' },
        myBidCents: 5_000,
        currentBidCents: 5_000,
        standing: 'leading',
        proofState: null,
        disputeState: null,
      });
    });
  });

  describe('when the bidder was outbid', () => {
    it('shows the current leading amount and ignores proof and dispute data', () => {
      const item = toBidderBidItem(
        record({
          myBids: [bid({ status: 'OUTBID' })],
          standingAmountCents: cents(8_000),
          proofReviewStatus: 'APPROVED',
          latestDisputeStatus: 'OPEN',
        }),
      );

      expect(item).toMatchObject({ standing: 'outbid', currentBidCents: 8_000, proofState: null, disputeState: null });
    });
  });

  describe('when the bidder won', () => {
    it('maps proof and latest dispute states', () => {
      const item = toBidderBidItem(
        record({
          status: 'CLOSED',
          outcome: 'DISPUTED',
          myBids: [bid({ status: 'WON' })],
          proofReviewStatus: 'APPROVED',
          latestDisputeStatus: 'ARBITRATION',
        }),
      );

      expect(item).toMatchObject({ standing: 'won', proofState: 'approved', disputeState: 'under_arbitration' });
    });

    it('reports none when no proof row exists and null when no dispute exists', () => {
      const item = toBidderBidItem(
        record({ status: 'CLOSED', outcome: 'AWAITING_PROOF', myBids: [bid({ status: 'WON' })] }),
      );

      expect(item).toMatchObject({ proofState: 'none', disputeState: null });
    });
  });

  describe('when the auction was refunded', () => {
    it('maps the refunded standing with proof and dispute states', () => {
      const item = toBidderBidItem(
        record({
          status: 'CLOSED',
          outcome: 'REFUNDED',
          myBids: [bid({ status: 'WON' })],
          proofReviewStatus: 'REJECTED',
          latestDisputeStatus: 'RESOLVED_REFUND',
        }),
      );

      expect(item).toMatchObject({ standing: 'refunded', proofState: 'rejected', disputeState: 'resolved_refunded' });
    });
  });

  describe('when the athlete missed the proof deadline', () => {
    it('maps refunded with no proof and no dispute', () => {
      const item = toBidderBidItem(
        record({ status: 'CLOSED', outcome: 'FORFEITED_FEE', myBids: [bid({ status: 'WON' })] }),
      );

      expect(item).toMatchObject({ standing: 'refunded', proofState: 'none', disputeState: null });
    });
  });

  describe('when the bidder has no bids', () => {
    it('returns null', () => {
      expect(toBidderBidItem(record({ myBids: [] }))).toBeNull();
    });
  });

  describe('when the bidder has several bids', () => {
    it('uses the collapsed bid for amount and standing', () => {
      const item = toBidderBidItem(
        record({
          myBids: [
            bid({ id: 'a', amount: 5_000, status: 'OUTBID' }),
            bid({ id: 'b', amount: 7_000, status: 'LEADING' }),
          ],
        }),
      );

      expect(item).toMatchObject({ myBidCents: 7_000, standing: 'leading' });
    });
  });

  describe('when nobody leads the auction', () => {
    it('reports a null current bid', () => {
      expect(toBidderBidItem(record({ standingAmountCents: null }))?.currentBidCents).toBeNull();
    });
  });
});

describe('toBidderBidList', () => {
  const now = new Date('2026-12-29T12:00:00Z');

  describe('when records arrive out of order', () => {
    it('orders by closeAt descending', () => {
      const early = record({ auctionId: auctionId('early'), closeAt: new Date('2026-12-01T00:00:00Z') });
      const late = record({ auctionId: auctionId('late'), closeAt: new Date('2026-12-20T00:00:00Z') });
      const list = toBidderBidList([early, late], now);

      expect(list.items.map((item) => item.auctionId)).toEqual(['late', 'early']);
      expect(list.serverNow).toBe('2026-12-29T12:00:00.000Z');
    });
  });

  describe('when a record has no bids', () => {
    it('skips it', () => {
      expect(toBidderBidList([record({ myBids: [] })], now).items).toEqual([]);
    });
  });

  describe('when there are more records than the cap', () => {
    it('keeps the cap and flags truncated', () => {
      const records = Array.from({ length: BIDDER_BID_LIST_LIMIT + 1 }, (_unused, index) =>
        record({ auctionId: auctionId(`auction-${index}`), closeAt: new Date(2_000_000_000_000 - index * 1_000) }),
      );
      const list = toBidderBidList(records, now);

      expect(list.items).toHaveLength(BIDDER_BID_LIST_LIMIT);
      expect(list.truncated).toBe(true);
    });
  });

  describe('when records are exactly at the cap', () => {
    it('is not truncated', () => {
      const records = Array.from({ length: BIDDER_BID_LIST_LIMIT }, (_unused, index) =>
        record({ auctionId: auctionId(`auction-${index}`) }),
      );

      expect(toBidderBidList(records, now).truncated).toBe(false);
    });
  });
});
