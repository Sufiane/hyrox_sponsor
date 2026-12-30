import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId, bidderId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { GetBidderAuctionUsecaseDb } from './get-bidder-auction.usecase.db';

const me = bidderId('bidder-1');

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'auction-1',
    zone: 'LEFT_PEC',
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    closeAt: new Date('2026-12-20T10:00:00Z'),
    proofDeadlineAt: null,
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
        bidderId: 'bidder-1',
        amountCents: 6_000,
        placedAt: new Date('2026-12-02T10:00:00Z'),
        status: 'WON',
      },
      {
        id: 'bid-3',
        bidderId: 'bidder-2',
        amountCents: 9_000,
        placedAt: new Date('2026-12-03T10:00:00Z'),
        status: 'LEADING',
      },
    ],
    sponsorshipProof: {
      reviewStatus: 'APPROVED',
      submittedAt: new Date('2026-12-21T10:00:00Z'),
      reviewedAt: new Date('2026-12-22T10:00:00Z'),
      mediaKind: 'PHOTO',
    },
    disputes: [{ status: 'OPEN', createdAt: new Date('2026-12-23T10:00:00Z'), resolvedAt: null }],
    raceEntry: {
      athlete: { id: 'athlete-1', name: 'Sam Kowalski' },
      race: { id: 'race-1', name: 'Hyrox Chicago', location: 'Chicago', date: new Date('2027-01-01T10:00:00Z') },
    },
    ...overrides,
  };
}

describe('GetBidderAuctionUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: GetBidderAuctionUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new GetBidderAuctionUsecaseDb(prisma);
  });

  describe('when the query runs', () => {
    beforeEach(() => {
      prisma.auction.findFirst.mockResolvedValue(null);
    });

    it('scopes to auctions the bidder has a non-withdrawn bid on', async () => {
      await db.findBidderAuction(auctionId('auction-1'), me);

      const args = prisma.auction.findFirst.mock.calls[0][0] as { where: unknown };

      expect(args.where).toEqual({
        id: 'auction-1',
        bids: { some: { bidderId: me, status: { not: 'WITHDRAWN' } } },
      });
    });

    it('selects no reason, resolution note, rejection reason, media key or payment field', async () => {
      await db.findBidderAuction(auctionId('auction-1'), me);

      const serialized = JSON.stringify(prisma.auction.findFirst.mock.calls[0][0]);

      expect(serialized).not.toMatch(/reason|resolutionNotes|rejectionReason|mediaKey|stripe|commission|email|escrow/i);
    });
  });

  describe('when the auction is not visible to the bidder', () => {
    it('returns null', async () => {
      prisma.auction.findFirst.mockResolvedValue(null);

      await expect(db.findBidderAuction(auctionId('auction-1'), me)).resolves.toBeNull();
    });
  });

  describe('when a row comes back', () => {
    it('keeps own bids newest first, derives the standing amount and maps nested records', async () => {
      prisma.auction.findFirst.mockResolvedValue(row() as never);

      const record = await db.findBidderAuction(auctionId('auction-1'), me);

      expect(record?.myBids.map((bid) => bid.id)).toEqual(['bid-2', 'bid-1']);
      expect(record?.standingAmountCents).toBe(9_000);
      expect(record?.proof?.reviewStatus).toBe('APPROVED');
      expect(record?.latestDispute?.status).toBe('OPEN');
      expect(record?.race.location).toBe('Chicago');
    });
  });

  describe('when there is no proof or dispute', () => {
    it('returns nulls', async () => {
      prisma.auction.findFirst.mockResolvedValue(row({ sponsorshipProof: null, disputes: [], bids: [] }) as never);

      const record = await db.findBidderAuction(auctionId('auction-1'), me);

      expect(record).toMatchObject({ proof: null, latestDispute: null, standingAmountCents: null, myBids: [] });
    });
  });
});
