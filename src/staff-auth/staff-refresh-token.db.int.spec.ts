import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { StaffRefreshTokenDb } from './staff-refresh-token.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const DAY_MILLIS = 86_400_000;
const now = new Date('2026-12-16T12:00:00Z');
const cutoff = new Date(now.getTime() - 30 * DAY_MILLIS);

function daysFromNow(days: number): Date {
  return new Date(now.getTime() + days * DAY_MILLIS);
}

describe.skipIf(!reachable)('StaffRefreshTokenDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: StaffRefreshTokenDb;
  let staffId: string;

  async function seed(expiresAt: Date, revokedAt: Date | null = null): Promise<string> {
    const row = await prisma.staffRefreshToken.create({
      data: { staffId, tokenHash: randomUUID(), expiresAt, revokedAt },
    });

    return row.id;
  }

  async function remainingIds(): Promise<string[]> {
    const rows = await prisma.staffRefreshToken.findMany();

    return rows.map((row) => row.id);
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new StaffRefreshTokenDb(prisma);
  });

  beforeEach(async () => {
    await prisma.staffRefreshToken.deleteMany();
    await prisma.staffMember.deleteMany();

    const staff = await prisma.staffMember.create({
      data: { name: 'Staff', email: `${randomUUID()}@example.com`, passwordHash: 'hash' },
    });

    staffId = staff.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('deleteExpiredBatch', () => {
    describe('when expires_at is older than the cutoff', () => {
      it('deletes the row', async () => {
        await seed(daysFromNow(-31));

        expect(await db.deleteExpiredBatch(cutoff, 1_000)).toBe(1);
        expect(await remainingIds()).toEqual([]);
      });
    });

    describe('when expired but within the grace window', () => {
      it('keeps the row', async () => {
        const id = await seed(daysFromNow(-29));

        expect(await db.deleteExpiredBatch(cutoff, 1_000)).toBe(0);
        expect(await remainingIds()).toEqual([id]);
      });
    });

    describe('when revoked but not yet expired', () => {
      it('keeps the row', async () => {
        const id = await seed(daysFromNow(10), daysFromNow(-1));

        expect(await db.deleteExpiredBatch(cutoff, 1_000)).toBe(0);
        expect(await remainingIds()).toEqual([id]);
      });
    });

    describe('when revoked and expired beyond the cutoff', () => {
      it('deletes the row', async () => {
        await seed(daysFromNow(-40), daysFromNow(-41));

        expect(await db.deleteExpiredBatch(cutoff, 1_000)).toBe(1);
        expect(await remainingIds()).toEqual([]);
      });
    });

    describe('when more rows qualify than the limit', () => {
      it('deletes exactly the limit', async () => {
        await seed(daysFromNow(-33));
        await seed(daysFromNow(-32));
        await seed(daysFromNow(-31));

        expect(await db.deleteExpiredBatch(cutoff, 2)).toBe(2);
        expect(await remainingIds()).toHaveLength(1);
      });
    });
  });
});
