import type { Mock } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { PUBLIC_ENTRY_BASE } from '../public-results/public-entry-where';
import { PublicAuctionsDb } from './public-auctions.db';

function auctionRow(overrides: Record<string, unknown> = {}): never {
  return {
    id: 'auction-1',
    zone: 'LEFT_PEC',
    status: 'OPEN',
    outcome: 'PENDING',
    openAt: new Date('2026-11-30T12:00:00Z'),
    closeAt: new Date('2026-12-02T12:00:00Z'),
    floorPriceCents: 2_000,
    bids: [{ id: 'bid-2', amountCents: 3_000, status: 'LEADING' }],
    raceEntry: {
      division: 'SINGLE_OPEN_MEN',
      athlete: { id: 'athlete-1', name: 'Sam Kowalski', country: 'ES', countryPublic: true },
      race: {
        id: 'race-1',
        name: 'Hyrox Chicago',
        location: 'Chicago',
        date: new Date('2027-01-01T10:00:00Z'),
        timezone: 'America/Chicago',
      },
    },
    ...overrides,
  } as never;
}

describe('PublicAuctionsDb', () => {
  const id = auctionId('auction-1');
  let prisma: DeepMockProxy<PrismaService>;
  let db: PublicAuctionsDb;
  let groupBy: Mock;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    groupBy = prisma.bid.groupBy as unknown as Mock;
    db = new PublicAuctionsDb(prisma);
  });

  describe('findDetail', () => {
    describe('when the auction is not public or missing', () => {
      beforeEach(() => {
        prisma.auction.findFirst.mockResolvedValue(null);
      });

      it('returns null without reading bids', async () => {
        await expect(db.findDetail(id)).resolves.toBeNull();
        expect(prisma.bid.findMany).not.toHaveBeenCalled();
      });

      it('filters on the public entry rule', async () => {
        await db.findDetail(id);

        expect(prisma.auction.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id, raceEntry: PUBLIC_ENTRY_BASE } }),
        );
      });
    });

    describe('when the auction is public', () => {
      beforeEach(() => {
        prisma.auction.findFirst.mockResolvedValue(auctionRow());
        prisma.bid.findMany.mockResolvedValue([
          { id: 'bid-1', bidderId: 'bidder-1', amountCents: 2_500, placedAt: new Date('2026-12-01T10:00:00Z') },
          { id: 'bid-2', bidderId: 'bidder-2', amountCents: 3_000, placedAt: new Date('2026-12-01T10:05:00Z') },
        ] as never);
      });

      it('maps the record with branded ids and public country', async () => {
        const record = await db.findDetail(id);

        expect(record).toMatchObject({
          id: 'auction-1',
          zone: 'LEFT_PEC',
          floorPriceCents: 2_000,
          standingBids: [{ id: 'bid-2', amountCents: 3_000, status: 'LEADING' }],
          athlete: { id: 'athlete-1', name: 'Sam Kowalski', country: 'ES' },
          race: { id: 'race-1', division: 'SINGLE_OPEN_MEN', timezone: 'America/Chicago' },
        });
        expect(record?.bids).toHaveLength(2);
      });

      it('reads visible bids oldest first excluding withdrawn and payment-failed ones', async () => {
        await db.findDetail(id);

        expect(prisma.bid.findMany).toHaveBeenCalledWith({
          where: { auctionId: id, status: { notIn: ['WITHDRAWN', 'PAYMENT_FAILED'] } },
          orderBy: [{ placedAt: 'asc' }, { id: 'asc' }],
          select: { id: true, bidderId: true, amountCents: true, placedAt: true },
        });
      });

      it('selects no email, card, stripe or fee column', async () => {
        await db.findDetail(id);

        const serialized = JSON.stringify(prisma.auction.findFirst.mock.calls[0][0]);

        expect(serialized).not.toMatch(/email|card|stripe|commission|processingFee|proof|dispute|strike/i);
      });
    });

    describe('when the athlete keeps the country private', () => {
      beforeEach(() => {
        prisma.auction.findFirst.mockResolvedValue(
          auctionRow({
            raceEntry: {
              division: 'SINGLE_OPEN_MEN',
              athlete: { id: 'athlete-1', name: 'Sam Kowalski', country: 'ES', countryPublic: false },
              race: { id: 'race-1', name: 'n', location: 'l', date: new Date(), timezone: 'UTC' },
            },
          }),
        );
        prisma.bid.findMany.mockResolvedValue([]);
      });

      it('returns a null country', async () => {
        await expect(db.findDetail(id)).resolves.toMatchObject({ athlete: { country: null } });
      });
    });
  });

  describe('findPage', () => {
    const query = {
      filters: { raceId: null, athleteId: null, zone: null, statuses: ['OPEN' as const] },
      after: null,
      dir: 'asc' as const,
      take: 21,
    };

    beforeEach(() => {
      prisma.auction.findMany.mockResolvedValue([auctionRow()]);
    });

    it('orders by closeAt then id in the requested direction', async () => {
      await db.findPage(query);

      expect(prisma.auction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ orderBy: [{ closeAt: 'asc' }, { id: 'asc' }], take: 21 }),
      );
    });

    it('applies the public entry rule', async () => {
      await db.findPage(query);

      expect(prisma.auction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { AND: [{ raceEntry: { ...PUBLIC_ENTRY_BASE } }, { status: { in: ['OPEN'] } }] },
        }),
      );
    });

    it('returns mapped records', async () => {
      await expect(db.findPage(query)).resolves.toMatchObject([{ id: 'auction-1' }]);
    });

    describe('when closed bids are listed descending', () => {
      it('orders descending', async () => {
        await db.findPage({ ...query, dir: 'desc' });

        expect(prisma.auction.findMany).toHaveBeenCalledWith(
          expect.objectContaining({ orderBy: [{ closeAt: 'desc' }, { id: 'desc' }] }),
        );
      });
    });
  });

  describe('countVisibleBids', () => {
    describe('when there are no ids', () => {
      it('skips the query', async () => {
        await expect(db.countVisibleBids([])).resolves.toEqual(new Map());
        expect(groupBy).not.toHaveBeenCalled();
      });
    });

    describe('when there are ids', () => {
      beforeEach(() => {
        groupBy.mockResolvedValue([{ auctionId: 'auction-1', _count: { _all: 4 } }] as never);
      });

      it('groups visible bids per auction', async () => {
        const counts = await db.countVisibleBids([id, auctionId('auction-2')]);

        expect(counts.get(id)).toBe(4);
        expect(counts.get(auctionId('auction-2'))).toBeUndefined();
        expect(groupBy).toHaveBeenCalledWith({
          by: ['auctionId'],
          where: { auctionId: { in: [id, 'auction-2'] }, status: { notIn: ['WITHDRAWN', 'PAYMENT_FAILED'] } },
          _count: { _all: true },
        });
      });
    });
  });
});
