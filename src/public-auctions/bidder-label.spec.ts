import { bidderId, bidId } from '../common/ids';
import { assignBidderOrdinals, bidderLabel } from './bidder-label';

function bid(
  id: string,
  bidder: string,
  placedAt: string,
): { id: ReturnType<typeof bidId>; bidderId: ReturnType<typeof bidderId>; placedAt: Date } {
  return { id: bidId(id), bidderId: bidderId(bidder), placedAt: new Date(placedAt) };
}

describe('bidderLabel', () => {
  it('prefixes the ordinal', () => {
    expect(bidderLabel(3)).toBe('Bidder #3');
  });
});

describe('assignBidderOrdinals', () => {
  describe('when bidders bid in turn', () => {
    it('ranks them by first bid', () => {
      const ordinals = assignBidderOrdinals([
        bid('b1', 'zed', '2026-12-01T10:00:00Z'),
        bid('b2', 'amy', '2026-12-01T10:01:00Z'),
        bid('b3', 'zed', '2026-12-01T10:02:00Z'),
      ]);

      expect(ordinals.get(bidderId('zed'))).toBe(1);
      expect(ordinals.get(bidderId('amy'))).toBe(2);
      expect(ordinals.size).toBe(2);
    });
  });

  describe('when bids arrive unordered', () => {
    it('ranks by placedAt, not input order', () => {
      const ordinals = assignBidderOrdinals([
        bid('b2', 'amy', '2026-12-01T10:01:00Z'),
        bid('b1', 'zed', '2026-12-01T10:00:00Z'),
      ]);

      expect(ordinals.get(bidderId('zed'))).toBe(1);
      expect(ordinals.get(bidderId('amy'))).toBe(2);
    });
  });

  describe('when two bids share placedAt', () => {
    it('breaks the tie by bid id', () => {
      const ordinals = assignBidderOrdinals([
        bid('b2', 'amy', '2026-12-01T10:00:00Z'),
        bid('b1', 'zed', '2026-12-01T10:00:00Z'),
      ]);

      expect(ordinals.get(bidderId('zed'))).toBe(1);
      expect(ordinals.get(bidderId('amy'))).toBe(2);
    });
  });

  describe('when there are no bids', () => {
    it('returns an empty map', () => {
      expect(assignBidderOrdinals([]).size).toBe(0);
    });
  });
});
