import { athleteId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ReconcileReadinessUsecaseDb } from './reconcile-readiness.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const now = new Date('2026-12-14T12:00:00.000Z');
const FRESH = new Date('2026-12-14T11:30:00.000Z');
const HOURS_AGO = new Date('2026-12-14T06:00:00.000Z');
const OLD = new Date('2026-12-12T12:00:00.000Z');

describe.skipIf(!reachable)('ReconcileReadinessUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ReconcileReadinessUsecaseDb;

  async function athleteWith(suffix: string, overrides: Parameters<typeof createAthlete>[1] = {}): Promise<string> {
    const athlete = await createAthlete(prisma, { stripeConnectAccountId: `acct_${suffix}`, ...overrides });

    return athlete.id;
  }

  async function staleIds(limit = 50, after: string | null = null): Promise<string[]> {
    const rows = await db.findStale(now, limit, after === null ? null : athleteId(after));

    return rows.map((row) => row.athleteId);
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ReconcileReadinessUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.athlete.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete has no Connect account', () => {
    it('is not returned', async () => {
      await createAthlete(prisma, { stripeConnectSyncedAt: null });

      await expect(staleIds()).resolves.toEqual([]);
    });
  });

  describe('when the athlete is READY and synced recently', () => {
    it('is not returned', async () => {
      await athleteWith('ready_fresh', {
        stripeConnectDetailsSubmitted: true,
        stripeConnectPayoutsEnabled: true,
        stripeConnectSyncedAt: FRESH,
      });

      await expect(staleIds()).resolves.toEqual([]);
    });
  });

  describe('when the athlete is not READY', () => {
    describe('and was synced under an hour ago', () => {
      it('is excluded', async () => {
        await athleteWith('not_ready_fresh', {
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: false,
          stripeConnectSyncedAt: FRESH,
        });

        await expect(staleIds()).resolves.toEqual([]);
      });
    });

    describe('and was synced over an hour ago', () => {
      it('is returned', async () => {
        const notReady = await athleteWith('not_ready_old', {
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: false,
          stripeConnectSyncedAt: HOURS_AGO,
        });

        await expect(staleIds()).resolves.toEqual([notReady]);
      });
    });
  });

  describe('when the athlete was never synced', () => {
    it('is returned', async () => {
      const unsynced = await athleteWith('unsynced', {
        stripeConnectDetailsSubmitted: true,
        stripeConnectPayoutsEnabled: true,
        stripeConnectSyncedAt: null,
      });

      await expect(staleIds()).resolves.toEqual([unsynced]);
    });
  });

  describe('when a READY athlete synced over 24 hours ago', () => {
    let waiting: string;
    let idle: string;

    beforeEach(async () => {
      const ready = {
        stripeConnectDetailsSubmitted: true,
        stripeConnectPayoutsEnabled: true,
        stripeConnectSyncedAt: OLD,
      };
      waiting = await athleteWith('waiting', ready);
      idle = await athleteWith('idle', ready);
      const entry = await createRaceEntry(prisma, { athleteId: waiting });
      await createAuction(prisma, { raceEntryId: entry.id, status: 'CLOSED', outcome: 'PROOF_APPROVED' });
      const idleEntry = await createRaceEntry(prisma, { athleteId: idle });
      await createAuction(prisma, { raceEntryId: idleEntry.id, status: 'CLOSED', outcome: 'COMPLETED' });
    });

    it('returns only the one with a PROOF_APPROVED auction waiting', async () => {
      await expect(staleIds()).resolves.toEqual([waiting]);
    });
  });

  describe('when several athletes are stale', () => {
    let ids: string[];

    beforeEach(async () => {
      ids = [await athleteWith('a1'), await athleteWith('a2'), await athleteWith('a3')];
      ids.sort();
    });

    it('pages by id with a keyset cursor', async () => {
      const first = await staleIds(2);
      const second = await staleIds(2, first[1]);

      expect([...first, ...second]).toEqual(ids);
    });
  });
});
