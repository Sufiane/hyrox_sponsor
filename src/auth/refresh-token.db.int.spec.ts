import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { RefreshTokenDb } from './refresh-token.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const DAY_MILLIS = 86_400_000;
const now = new Date('2026-12-16T12:00:00Z');
const cutoff = new Date(now.getTime() - 30 * DAY_MILLIS);

function daysFromNow(days: number): Date {
  return new Date(now.getTime() + days * DAY_MILLIS);
}

describe.skipIf(!reachable)('RefreshTokenDb deleteExpiredBatch (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: RefreshTokenDb;
  let athleteId: string;

  async function seed(expiresAt: Date, revokedAt: Date | null = null): Promise<string> {
    const row = await prisma.refreshToken.create({
      data: { athleteId, tokenHash: randomUUID(), expiresAt, revokedAt },
    });

    return row.id;
  }

  async function remainingIds(): Promise<string[]> {
    const rows = await prisma.refreshToken.findMany({ select: { id: true } });

    return rows.map((row) => row.id);
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new RefreshTokenDb(prisma);
  });

  beforeEach(async () => {
    await prisma.refreshToken.deleteMany();
    await prisma.athlete.deleteMany();
    athleteId = (await createAthlete(prisma)).id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when expires_at is older than the cutoff', () => {
    it('deletes the row', async () => {
      const id = await seed(daysFromNow(-31));

      const deleted = await db.deleteExpiredBatch(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await remainingIds()).not.toContain(id);
    });
  });

  describe('when the token is expired but within the grace window', () => {
    it('keeps the row', async () => {
      const id = await seed(daysFromNow(-29));

      const deleted = await db.deleteExpiredBatch(cutoff, 100);

      expect(deleted).toBe(0);
      expect(await remainingIds()).toContain(id);
    });
  });

  describe('when the token is revoked but not yet expired', () => {
    it('keeps the row', async () => {
      const id = await seed(daysFromNow(5), daysFromNow(-1));

      const deleted = await db.deleteExpiredBatch(cutoff, 100);

      expect(deleted).toBe(0);
      expect(await remainingIds()).toContain(id);
    });
  });

  describe('when the token is revoked and expired beyond the cutoff', () => {
    it('deletes the row', async () => {
      const id = await seed(daysFromNow(-40), daysFromNow(-41));

      const deleted = await db.deleteExpiredBatch(cutoff, 100);

      expect(deleted).toBe(1);
      expect(await remainingIds()).not.toContain(id);
    });
  });

  describe('when more rows qualify than the limit', () => {
    it('deletes exactly the limit', async () => {
      await seed(daysFromNow(-40));
      await seed(daysFromNow(-41));
      await seed(daysFromNow(-42));

      const deleted = await db.deleteExpiredBatch(cutoff, 2);

      expect(deleted).toBe(2);
      expect(await remainingIds()).toHaveLength(1);
    });
  });
});
