import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { bidderId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { BidderStrikeDb } from './bidder-strike.db';

describe('BidderStrikeDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: BidderStrikeDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new BidderStrikeDb(prisma);
  });

  describe('findByBidder', () => {
    it('lists strikes newest first with brands applied', async () => {
      const createdAt = new Date('2026-12-01T00:00:00Z');
      prisma.bidderStrike.findMany.mockResolvedValue([
        { id: 'strike-1', reason: 'payment_failed', triggeringAuctionId: 'auction-1', createdAt, reversedAt: null },
        { id: 'strike-2', reason: 'dispute_lost', triggeringAuctionId: null, createdAt, reversedAt: createdAt },
      ] as never);

      const result = await db.findByBidder(bidderId('bidder-1'));

      expect(prisma.bidderStrike.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { bidderId: 'bidder-1' }, orderBy: { createdAt: 'desc' } }),
      );
      expect(result).toEqual([
        { id: 'strike-1', reason: 'payment_failed', auctionId: 'auction-1', createdAt, reversedAt: null },
        { id: 'strike-2', reason: 'dispute_lost', auctionId: null, createdAt, reversedAt: createdAt },
      ]);
    });
  });

  describe('countActive', () => {
    it('counts unreversed strikes inside the expiry window', async () => {
      prisma.bidderStrike.count.mockResolvedValue(2);
      const now = new Date('2026-12-01T00:00:00Z');

      await expect(db.countActive(bidderId('bidder-1'), now, { expiryDays: 180 })).resolves.toBe(2);
      expect(prisma.bidderStrike.count).toHaveBeenCalledWith({
        where: { bidderId: 'bidder-1', reversedAt: null, createdAt: { gt: new Date('2026-06-04T00:00:00Z') } },
      });
    });
  });

  describe('findSummary', () => {
    it('selects the ban columns', async () => {
      prisma.bidder.findUnique.mockResolvedValue(null);

      await expect(db.findSummary(bidderId('bidder-1'))).resolves.toBeNull();
      expect(prisma.bidder.findUnique).toHaveBeenCalledWith({
        where: { id: 'bidder-1' },
        select: { bannedAt: true, banExpiresAt: true, banReason: true },
      });
    });
  });
});
