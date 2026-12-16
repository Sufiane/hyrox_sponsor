import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { PrismaService } from '../prisma/prisma.service';
import { RefreshTokenDb } from './refresh-token.db';

describe('RefreshTokenDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: RefreshTokenDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new RefreshTokenDb(prisma);
  });

  describe('deleteExpiredBatch', () => {
    describe('when rows are deleted', () => {
      it('runs one raw delete and returns the deleted count', async () => {
        prisma.$executeRaw.mockResolvedValue(7);

        const result = await db.deleteExpiredBatch(new Date('2026-11-16T00:00:00Z'), 1_000);

        expect(result).toBe(7);
        expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      });
    });
  });
});
