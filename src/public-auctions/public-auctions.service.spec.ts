import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { InvalidValueError, NotFoundError } from '../common/domain-error';
import { athleteId, auctionId, bidderId, bidId, raceId } from '../common/ids';
import { cents } from '../common/money';
import { encodeAuctionCursor } from './auction-cursor';
import type { AuctionDetailRecord, AuctionRecord, VisibleBid } from './dto/public-auction-record';
import { ListPublicAuctionsQueryDto } from './dto/list-public-auctions-query.dto';
import { PublicAuctionsDb } from './public-auctions.db';
import { PublicAuctionsService } from './public-auctions.service';

const now = new Date('2026-12-01T12:00:00Z');

function auction(id: string, overrides: Partial<AuctionRecord> = {}): AuctionRecord {
  return {
    id: auctionId(id),
    zone: 'LEFT_PEC',
    status: 'OPEN',
    outcome: 'PENDING',
    openAt: new Date('2026-11-30T12:00:00Z'),
    closeAt: new Date('2026-12-02T12:00:00Z'),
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

function visibleBid(index: number, bidder = `bidder-${index}`): VisibleBid {
  return {
    id: bidId(`bid-${String(index).padStart(3, '0')}`),
    bidderId: bidderId(bidder),
    amountCents: cents(2_000 + index * 500),
    placedAt: new Date(Date.UTC(2026, 11, 1, 0, index)),
  };
}

function detail(bids: VisibleBid[], overrides: Partial<AuctionRecord> = {}): AuctionDetailRecord {
  const last = bids[bids.length - 1];

  return {
    ...auction('auction-1', {
      standingBids: last ? [{ id: last.id, amountCents: last.amountCents, status: 'LEADING' }] : [],
      ...overrides,
    }),
    bids,
  };
}

function query(overrides: Partial<ListPublicAuctionsQueryDto> = {}): ListPublicAuctionsQueryDto {
  return Object.assign(new ListPublicAuctionsQueryDto(), overrides);
}

describe('PublicAuctionsService', () => {
  let db: DeepMockProxy<PublicAuctionsDb>;
  let service: PublicAuctionsService;
  let warn: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    db = mockDeep<PublicAuctionsDb>();
    service = new PublicAuctionsService(db);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    warn.mockRestore();
  });

  describe('getDetail', () => {
    describe('when the auction is missing or not public', () => {
      beforeEach(() => {
        db.findDetail.mockResolvedValue(null);
      });

      it('throws auction_not_found', async () => {
        await expect(service.getDetail(auctionId('auction-1'))).rejects.toThrow(NotFoundError);
        await expect(service.getDetail(auctionId('auction-1'))).rejects.toThrow('auction_not_found');
      });

      it('logs the id', async () => {
        await service.getDetail(auctionId('auction-1')).catch(() => undefined);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      });
    });

    describe('when the auction is open with bids', () => {
      beforeEach(() => {
        db.findDetail.mockResolvedValue(detail([visibleBid(1, 'amy'), visibleBid(2, 'zed'), visibleBid(3, 'amy')]));
      });

      it('lists the history newest first with stable labels and the leader flagged', async () => {
        const result = await service.getDetail(auctionId('auction-1'));

        expect(result.bids.map((bid) => [bid.bidderLabel, bid.amountCents, bid.leading])).toEqual([
          ['Bidder #1', 3_500, true],
          ['Bidder #2', 3_000, false],
          ['Bidder #1', 2_500, false],
        ]);
        expect(result.bidsTruncated).toBe(false);
        expect(result.bidCount).toBe(3);
        expect(result.currentBidCents).toBe(3_500);
        expect(result.minNextBidCents).toBe(4_000);
      });

      it('stamps one serverNow', async () => {
        const result = await service.getDetail(auctionId('auction-1'));

        expect(result.serverNow).toEqual(now);
      });
    });

    describe('when the history exceeds 50 bids', () => {
      beforeEach(() => {
        const bids = Array.from({ length: 52 }, (_, i) => visibleBid(i + 1, i === 0 ? 'first' : `bidder-${i}`));

        db.findDetail.mockResolvedValue(detail(bids));
      });

      it('returns the newest 50 and flags truncation', async () => {
        const result = await service.getDetail(auctionId('auction-1'));

        expect(result.bids).toHaveLength(50);
        expect(result.bids[0].amountCents).toBe(2_000 + 52 * 500);
        expect(result.bids[49].amountCents).toBe(2_000 + 3 * 500);
        expect(result.bidsTruncated).toBe(true);
        expect(result.bidCount).toBe(52);
      });

      it('keeps labels computed over the whole history', async () => {
        const result = await service.getDetail(auctionId('auction-1'));

        expect(result.bids[49].bidderLabel).toBe('Bidder #3');
        expect(result.bids[0].bidderLabel).toBe('Bidder #52');
      });
    });

    describe('when there are no bids', () => {
      beforeEach(() => {
        db.findDetail.mockResolvedValue(detail([]));
      });

      it('returns an empty history and the floor as minimum', async () => {
        const result = await service.getDetail(auctionId('auction-1'));

        expect(result.bids).toEqual([]);
        expect(result.currentBidCents).toBeNull();
        expect(result.minNextBidCents).toBe(2_000);
      });
    });

    describe('when the auction closed with a stale leader and a won bid', () => {
      beforeEach(() => {
        const bids = [visibleBid(1), visibleBid(2)];

        db.findDetail.mockResolvedValue(
          detail(bids, {
            status: 'CLOSED',
            outcome: 'AWAITING_PROOF',
            standingBids: [{ id: bids[0].id, amountCents: bids[0].amountCents, status: 'WON' }],
          }),
        );
      });

      it('flags the won bid as leading and exposes its price', async () => {
        const result = await service.getDetail(auctionId('auction-1'));

        expect(result.currentBidCents).toBe(2_500);
        expect(result.bids.map((bid) => bid.leading)).toEqual([false, true]);
        expect(result.minNextBidCents).toBeNull();
        expect(result.state).toBe('sponsored');
      });
    });

    describe('when the auction closed because payment failed', () => {
      beforeEach(() => {
        db.findDetail.mockResolvedValue(
          detail([visibleBid(1)], { status: 'CLOSED', outcome: 'PAYMENT_FAILED', standingBids: [] }),
        );
      });

      it('exposes no price and flags no leader', async () => {
        const result = await service.getDetail(auctionId('auction-1'));

        expect(result.currentBidCents).toBeNull();
        expect(result.bids.every((bid) => !bid.leading)).toBe(true);
        expect(result.state).toBe('available');
      });
    });
  });

  describe('list', () => {
    describe('when no status is given', () => {
      beforeEach(() => {
        db.findPage.mockResolvedValue([auction('auction-1')]);
        db.countVisibleBids.mockResolvedValue(new Map([[auctionId('auction-1'), 2]]));
      });

      it('lists open and scheduled auctions soonest first', async () => {
        await service.list(query());

        expect(db.findPage).toHaveBeenCalledWith({
          filters: { raceId: null, athleteId: null, zone: null, statuses: ['OPEN', 'SCHEDULED'] },
          after: null,
          dir: 'asc',
          take: 21,
        });
      });

      it('maps summaries with visible bid counts and serverNow', async () => {
        const result = await service.list(query());

        expect(result.items).toHaveLength(1);
        expect(result.items[0].bidCount).toBe(2);
        expect(result.nextCursor).toBeNull();
        expect(result.serverNow).toEqual(now);
      });
    });

    describe('when status is closed', () => {
      it('lists closed auctions newest first', async () => {
        db.findPage.mockResolvedValue([]);

        await service.list(query({ status: 'closed' }));

        expect(db.findPage).toHaveBeenCalledWith(
          expect.objectContaining({ dir: 'desc', filters: expect.objectContaining({ statuses: ['CLOSED'] }) }),
        );
      });
    });

    describe('when filters are given', () => {
      it('passes them to the db', async () => {
        db.findPage.mockResolvedValue([]);

        await service.list(
          query({ raceId: raceId('race-1'), athleteId: athleteId('athlete-1'), zone: 'ASS', limit: 5 }),
        );

        expect(db.findPage).toHaveBeenCalledWith(
          expect.objectContaining({
            take: 6,
            filters: { raceId: 'race-1', athleteId: 'athlete-1', zone: 'ASS', statuses: ['OPEN', 'SCHEDULED'] },
          }),
        );
      });
    });

    describe('when status is unknown', () => {
      it('throws auction_status_invalid and logs', async () => {
        await expect(service.list(query({ status: 'bogus' }))).rejects.toThrow(InvalidValueError);
        await expect(service.list(query({ status: 'bogus' }))).rejects.toThrow('auction_status_invalid');
        expect(warn).toHaveBeenCalled();
        expect(db.findPage).not.toHaveBeenCalled();
      });
    });

    describe('when the cursor is invalid', () => {
      it('throws cursor_invalid', async () => {
        await expect(service.list(query({ cursor: 'garbage' }))).rejects.toThrow('cursor_invalid');
        expect(db.findPage).not.toHaveBeenCalled();
      });
    });

    describe('when a cursor is given', () => {
      it('passes it decoded', async () => {
        db.findPage.mockResolvedValue([]);
        const closeAt = new Date('2026-12-02T12:00:00.000Z');

        await service.list(query({ cursor: encodeAuctionCursor({ closeAt, id: auctionId('auction-9') }) }));

        expect(db.findPage).toHaveBeenCalledWith(expect.objectContaining({ after: { closeAt, id: 'auction-9' } }));
      });
    });

    describe('when more rows exist than the limit', () => {
      beforeEach(() => {
        db.findPage.mockResolvedValue([auction('auction-1'), auction('auction-2'), auction('auction-3')]);
        db.countVisibleBids.mockResolvedValue(new Map());
      });

      it('trims to the limit and returns a cursor for the last item', async () => {
        const result = await service.list(query({ limit: 2 }));

        expect(result.items.map((item) => item.id)).toEqual(['auction-1', 'auction-2']);
        expect(result.nextCursor).toBe(
          encodeAuctionCursor({ closeAt: new Date('2026-12-02T12:00:00Z'), id: auctionId('auction-2') }),
        );
        expect(db.countVisibleBids).toHaveBeenCalledWith(['auction-1', 'auction-2']);
      });
    });
  });
});
