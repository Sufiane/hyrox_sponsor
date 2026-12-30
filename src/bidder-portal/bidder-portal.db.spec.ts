import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { bidderId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { BidderPortalDb } from './bidder-portal.db';

const me = bidderId('bidder-1');

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'auction-1',
    zone: 'LEFT_PEC',
    status: 'CLOSED',
    outcome: 'AWAITING_PROOF',
    closeAt: new Date('2026-12-20T12:00:00Z'),
    bids: [
      {
        id: 'bid-1',
        bidderId: 'bidder-1',
        amountCents: 5_000,
        placedAt: new Date('2026-12-01T10:00:00Z'),
        status: 'OUTBID',
      },
      {
        id: 'bid-2',
        bidderId: 'bidder-2',
        amountCents: 9_000,
        placedAt: new Date('2026-12-01T11:00:00Z'),
        status: 'WON',
      },
    ],
    sponsorshipProof: { reviewStatus: 'APPROVED' },
    disputes: [{ status: 'OPEN' }],
    raceEntry: {
      athlete: { id: 'athlete-1', name: 'Sam Kowalski' },
      race: { id: 'race-1', name: 'Hyrox Chicago', date: new Date('2027-01-01T10:00:00Z') },
    },
    ...overrides,
  };
}

describe('BidderPortalDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: BidderPortalDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new BidderPortalDb(prisma);
  });

  describe('findBidderAuth', () => {
    describe('when the bidder exists', () => {
      it('returns the id and token version only', async () => {
        prisma.bidder.findUnique.mockResolvedValue({ id: 'bidder-1', tokenVersion: 3 } as never);

        await expect(db.findBidderAuth(me)).resolves.toEqual({ id: 'bidder-1', tokenVersion: 3 });
        expect(prisma.bidder.findUnique).toHaveBeenCalledWith({
          where: { id: me },
          select: { id: true, tokenVersion: true },
        });
      });
    });

    describe('when the bidder is unknown', () => {
      it('returns null', async () => {
        prisma.bidder.findUnique.mockResolvedValue(null);

        await expect(db.findBidderAuth(me)).resolves.toBeNull();
      });
    });
  });

  describe('listBidderAuctionRows', () => {
    describe('when querying', () => {
      it('scopes to the bidder, excludes withdrawn bids, orders newest close first and applies the limit', async () => {
        prisma.auction.findMany.mockResolvedValue([]);

        await db.listBidderAuctionRows(me, 101);

        const args = prisma.auction.findMany.mock.calls[0][0] as {
          where: unknown;
          orderBy: unknown;
          take: number;
          select: Record<string, unknown>;
        };

        expect(args.where).toEqual({ bids: { some: { bidderId: me, status: { not: 'WITHDRAWN' } } } });
        expect(args.orderBy).toEqual([{ closeAt: 'desc' }, { id: 'desc' }]);
        expect(args.take).toBe(101);
        expect(args.select.bids).toMatchObject({
          where: { OR: [{ bidderId: me, status: { not: 'WITHDRAWN' } }, { status: { in: ['LEADING', 'WON'] } }] },
        });
      });

      it('selects no email, bidder id of others, reason, media or rejection fields', async () => {
        prisma.auction.findMany.mockResolvedValue([]);

        await db.listBidderAuctionRows(me, 101);

        const serialized = JSON.stringify(prisma.auction.findMany.mock.calls[0][0]);

        expect(serialized).not.toMatch(/email|reason|mediaKey|rejection|resolution|stripe|commission/i);
      });
    });

    describe('when rows come back', () => {
      it('splits own bids from the standing amount and brands the ids', async () => {
        prisma.auction.findMany.mockResolvedValue([row()] as never);

        const [record] = await db.listBidderAuctionRows(me, 101);

        expect(record.auctionId).toBe('auction-1');
        expect(record.myBids).toEqual([
          { id: 'bid-1', amountCents: 5_000, placedAt: new Date('2026-12-01T10:00:00Z'), status: 'OUTBID' },
        ]);
        expect(record.standingAmountCents).toBe(9_000);
        expect(record.proofReviewStatus).toBe('APPROVED');
        expect(record.latestDisputeStatus).toBe('OPEN');
        expect(record.athlete).toEqual({ id: 'athlete-1', name: 'Sam Kowalski' });
      });
    });

    describe('when there is no leading bid, proof or dispute', () => {
      it('returns nulls', async () => {
        prisma.auction.findMany.mockResolvedValue([
          row({
            bids: [{ id: 'bid-1', bidderId: 'bidder-1', amountCents: 5_000, placedAt: new Date(), status: 'OUTBID' }],
            sponsorshipProof: null,
            disputes: [],
          }),
        ] as never);

        const [record] = await db.listBidderAuctionRows(me, 101);

        expect(record).toMatchObject({ standingAmountCents: null, proofReviewStatus: null, latestDisputeStatus: null });
      });
    });
  });
});
