import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { PrismaService } from '../prisma/prisma.service';
import { HealthDb } from './health.db';

describe('HealthDb.ping', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: HealthDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new HealthDb(prisma);
  });

  describe('when the query succeeds', () => {
    beforeEach(() => {
      prisma.$queryRaw.mockResolvedValue([{ '?column?': 1 }]);
    });

    it('issues one query and resolves undefined', async () => {
      await expect(db.ping()).resolves.toBeUndefined();
      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the query rejects', () => {
    const failure = new Error('connection refused');

    beforeEach(() => {
      prisma.$queryRaw.mockRejectedValue(failure);
    });

    it('rejects with the same error', async () => {
      await expect(db.ping()).rejects.toBe(failure);
    });
  });
});
