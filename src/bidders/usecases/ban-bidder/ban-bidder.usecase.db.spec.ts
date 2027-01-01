import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { bidderId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { BanBidderUsecaseDb } from './ban-bidder.usecase.db';

const input = {
  bidderId: bidderId('bidder-1'),
  bannedAt: new Date('2027-01-01T00:00:00Z'),
  banExpiresAt: null,
  banReason: 'manual',
};

describe('BanBidderUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: BanBidderUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new BanBidderUsecaseDb(prisma);
  });

  describe('when the bidder exists', () => {
    it('writes the ban columns and returns true', async () => {
      prisma.bidder.updateMany.mockResolvedValue({ count: 1 });

      await expect(db.ban(input)).resolves.toBe(true);
      expect(prisma.bidder.updateMany).toHaveBeenCalledWith({
        where: { id: 'bidder-1' },
        data: { bannedAt: input.bannedAt, banExpiresAt: null, banReason: 'manual' },
      });
    });
  });

  describe('when the bidder does not exist', () => {
    it('returns false', async () => {
      prisma.bidder.updateMany.mockResolvedValue({ count: 0 });

      await expect(db.ban(input)).resolves.toBe(false);
    });
  });
});
