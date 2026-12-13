import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderRecoveryTokenHash } from '../../../common/bidder-recovery-token-hash';
import type { NormalizedEmail } from '../../../common/email';
import type { BidderId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { RequestBidderRecoveryUsecaseDb } from './request-bidder-recovery.usecase.db';

describe('RequestBidderRecoveryUsecaseDb', () => {
  const id = 'bidder-1' as BidderId;
  let prisma: DeepMockProxy<PrismaService>;
  let db: RequestBidderRecoveryUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new RequestBidderRecoveryUsecaseDb(prisma);
  });

  describe('findByEmail', () => {
    it('selects only the id and the default payment method', async () => {
      const row = { id: 'bidder-1', defaultPaymentMethodId: 'pm_1' };
      prisma.bidder.findUnique.mockResolvedValue(row as never);

      const result = await db.findByEmail('jamie@x.com' as NormalizedEmail);

      expect(result).toBe(row);
      expect(prisma.bidder.findUnique).toHaveBeenCalledWith({
        where: { email: 'jamie@x.com' },
        select: { id: true, defaultPaymentMethodId: true },
      });
    });
  });

  describe('findLatestCreatedAt', () => {
    describe('when the bidder has tokens', () => {
      it('returns the newest creation time', async () => {
        const createdAt = new Date('2026-12-12T10:00:00Z');
        prisma.bidderRecoveryToken.findFirst.mockResolvedValue({ createdAt } as never);

        const result = await db.findLatestCreatedAt(id);

        expect(result).toBe(createdAt);
        expect(prisma.bidderRecoveryToken.findFirst).toHaveBeenCalledWith({
          where: { bidderId: id },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
      });
    });

    describe('when the bidder has no tokens', () => {
      it('returns null', async () => {
        prisma.bidderRecoveryToken.findFirst.mockResolvedValue(null);

        expect(await db.findLatestCreatedAt(id)).toBeNull();
      });
    });
  });

  describe('countCreatedSince', () => {
    it('counts tokens created at or after the cutoff', async () => {
      const since = new Date('2026-12-12T09:00:00Z');
      prisma.bidderRecoveryToken.count.mockResolvedValue(3);

      const result = await db.countCreatedSince(id, since);

      expect(result).toBe(3);
      expect(prisma.bidderRecoveryToken.count).toHaveBeenCalledWith({
        where: { bidderId: id, createdAt: { gte: since } },
      });
    });
  });

  describe('issueToken', () => {
    it('supersedes unused tokens then creates the new one in one transaction', async () => {
      const input = {
        bidderId: id,
        tokenHash: 'a'.repeat(64) as BidderRecoveryTokenHash,
        expiresAt: new Date('2026-12-12T10:15:00Z'),
        now: new Date('2026-12-12T10:00:00Z'),
      };
      const tx = mockDeep<PrismaService>();
      tx.bidderRecoveryToken.create.mockResolvedValue({ id: 'row-1' } as never);
      prisma.$transaction.mockImplementation(((callback: (client: unknown) => unknown) => callback(tx)) as never);

      const result = await db.issueToken(input);

      expect(result).toEqual({ id: 'row-1' });
      expect(tx.bidderRecoveryToken.updateMany).toHaveBeenCalledWith({
        where: { bidderId: id, usedAt: null },
        data: { usedAt: input.now },
      });
      expect(tx.bidderRecoveryToken.create).toHaveBeenCalledWith({
        data: { bidderId: id, tokenHash: input.tokenHash, expiresAt: input.expiresAt },
        select: { id: true },
      });
    });
  });
});
