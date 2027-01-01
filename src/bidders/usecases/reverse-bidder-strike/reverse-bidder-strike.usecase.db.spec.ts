import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { bidderStrikeId, staffId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { BAN_REASON_STRIKE_LIMIT } from '../../bidder-strike.policy';
import { ReverseBidderStrikeUsecaseDb } from './reverse-bidder-strike.usecase.db';

const policy = { tempBanThreshold: 3, permanentBanThreshold: 5, tempBanDays: 14, expiryDays: 180 };
const at = new Date('2026-12-10T00:00:00Z');
const input = { strikeId: bidderStrikeId('strike-1'), staffId: staffId('staff-1'), at };

describe('ReverseBidderStrikeUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: ReverseBidderStrikeUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((callback: (tx: unknown) => unknown) => callback(prisma)) as never);
    prisma.$queryRaw.mockResolvedValue([
      { banned_at: new Date('2026-12-01T00:00:00Z'), ban_expires_at: null, ban_reason: BAN_REASON_STRIKE_LIMIT },
    ] as never);
    prisma.bidderStrike.updateMany.mockResolvedValue({ count: 1 });
    prisma.bidderStrike.count.mockResolvedValue(2);
    db = new ReverseBidderStrikeUsecaseDb(prisma, policy as never);
  });

  describe('when the reversed strike already expired', () => {
    it('leaves the ban untouched', async () => {
      prisma.bidderStrike.findUnique.mockResolvedValue({
        bidderId: 'bidder-1',
        createdAt: new Date('2026-01-01T00:00:00Z'),
      } as never);

      await expect(db.reverse(input)).resolves.toEqual({ status: 'reversed', activeCount: 2, unbanned: false });
      expect(prisma.bidder.update).not.toHaveBeenCalled();
    });
  });

  describe('when the reversed strike was active', () => {
    it('lifts the ban', async () => {
      prisma.bidderStrike.findUnique.mockResolvedValue({
        bidderId: 'bidder-1',
        createdAt: new Date('2026-12-01T00:00:00Z'),
      } as never);

      await expect(db.reverse(input)).resolves.toEqual({ status: 'reversed', activeCount: 2, unbanned: true });
      expect(prisma.bidder.update).toHaveBeenCalled();
    });
  });
});
