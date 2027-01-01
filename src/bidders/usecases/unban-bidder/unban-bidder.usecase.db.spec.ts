import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { bidderId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { UnbanBidderUsecaseDb } from './unban-bidder.usecase.db';

const at = new Date('2027-01-01T12:00:00Z');
const input = { bidderId: bidderId('bidder-1'), at };

describe('UnbanBidderUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: UnbanBidderUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((callback: (tx: unknown) => unknown) => callback(prisma)) as never);
    db = new UnbanBidderUsecaseDb(prisma);
  });

  describe('when the bidder does not exist', () => {
    it('reports not found without updating', async () => {
      prisma.$queryRaw.mockResolvedValue([] as never);

      await expect(db.unban(input)).resolves.toEqual({ status: 'not_found' });
      expect(prisma.bidder.update).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder has no ban', () => {
    it('reports not banned without updating', async () => {
      prisma.$queryRaw.mockResolvedValue([{ banned_at: null, ban_expires_at: null }] as never);

      await expect(db.unban(input)).resolves.toEqual({ status: 'not_banned' });
      expect(prisma.bidder.update).not.toHaveBeenCalled();
    });
  });

  describe('when the temporary ban already expired', () => {
    it('reports not banned', async () => {
      prisma.$queryRaw.mockResolvedValue([
        { banned_at: new Date('2026-12-01T00:00:00Z'), ban_expires_at: new Date('2026-12-15T00:00:00Z') },
      ] as never);

      await expect(db.unban(input)).resolves.toEqual({ status: 'not_banned' });
    });
  });

  describe('when the bidder is banned', () => {
    it('nulls the three ban columns and touches no strikes', async () => {
      prisma.$queryRaw.mockResolvedValue([
        { banned_at: new Date('2026-12-30T00:00:00Z'), ban_expires_at: null },
      ] as never);

      await expect(db.unban(input)).resolves.toEqual({ status: 'unbanned' });
      expect(prisma.bidder.update).toHaveBeenCalledWith({
        where: { id: 'bidder-1' },
        data: { bannedAt: null, banExpiresAt: null, banReason: null },
      });
      expect(prisma.bidderStrike.updateMany).not.toHaveBeenCalled();
    });
  });
});
