import { randomUUID } from 'node:crypto';
import type { AuctionOutcome, BodyZone, Prisma } from '@prisma/client';
import { raceEntryId, staffId, type RaceEntryId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { StaffBlockedPayoutsUsecaseDb } from './staff-blocked-payouts.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const DAY = 86_400_000;

const CONNECT_COLUMNS = [
  { status: 'NOT_STARTED', columns: {}, listed: true },
  { status: 'INCOMPLETE', columns: { stripeConnectAccountId: 'acct_incomplete' }, listed: true },
  {
    status: 'RESTRICTED',
    columns: { stripeConnectAccountId: 'acct_restricted', stripeConnectDetailsSubmitted: true },
    listed: true,
  },
  {
    status: 'READY',
    columns: {
      stripeConnectAccountId: 'acct_ready',
      stripeConnectDetailsSubmitted: true,
      stripeConnectPayoutsEnabled: true,
    },
    listed: false,
  },
] as const;

describe.skipIf(!reachable)('StaffBlockedPayoutsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: StaffBlockedPayoutsUsecaseDb;
  const now = new Date();
  const staff = staffId('staff-1');

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new StaffBlockedPayoutsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.sponsorshipProof.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.athlete.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function createBlockedEntry(
    athleteOverrides: Partial<Prisma.AthleteUncheckedCreateInput> = {},
    outcome: AuctionOutcome = 'PROOF_APPROVED',
    zone: BodyZone = 'LEFT_PEC',
  ): Promise<RaceEntryId> {
    const athlete = await createAthlete(prisma, { emailVerifiedAt: now, ...athleteOverrides });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const auction = await createAuction(prisma, { raceEntryId: entry.id, zone, status: 'CLOSED', outcome });

    await prisma.sponsorshipProof.create({
      data: {
        auctionId: auction.id,
        mediaKey: `sponsorship-proofs/${randomUUID()}/proof.mp4`,
        mediaKind: 'VIDEO',
        contentType: 'video/mp4',
        sizeBytes: 52_428_800,
        reviewStatus: 'APPROVED',
        reviewedAt: new Date(now.getTime() - 2 * DAY),
      },
    });

    return raceEntryId(entry.id);
  }

  describe('listBlocked', () => {
    describe.each(CONNECT_COLUMNS)('when the athlete connect status is $status', ({ columns, listed }) => {
      it(listed ? 'lists the entry' : 'does not list the entry', async () => {
        const id = await createBlockedEntry(columns);

        const { rows, total } = await db.listBlocked(100);

        expect(rows.some((row) => row.raceEntryId === id)).toBe(listed);
        expect(total).toBe(listed ? 1 : 0);
      });
    });

    describe('when the athlete is banned', () => {
      it('lists the entry with the flag', async () => {
        await createBlockedEntry({ isBanned: true });

        const { rows } = await db.listBlocked(100);

        expect(rows.map((row) => row.athlete.isBanned)).toEqual([true]);
      });
    });

    describe('when the email is unverified', () => {
      it('lists the entry with the flag', async () => {
        await createBlockedEntry({ emailVerifiedAt: null });

        const { rows } = await db.listBlocked(100);

        expect(rows.map((row) => row.athlete.emailVerified)).toEqual([false]);
      });
    });

    describe.each(['COMPLETED', 'NO_SALE'] as const)('when the auction outcome is %s', (outcome) => {
      it('lists nothing', async () => {
        await createBlockedEntry({}, outcome);

        await expect(db.listBlocked(100)).resolves.toEqual({ rows: [], total: 0 });
      });
    });

    describe('when there are more entries than the limit', () => {
      it('caps the rows and reports the full total', async () => {
        await createBlockedEntry();
        await createBlockedEntry();

        const { rows, total } = await db.listBlocked(1);

        expect(rows).toHaveLength(1);
        expect(total).toBe(2);
      });
    });
  });

  describe('findBlocked', () => {
    describe('when the entry is blocked', () => {
      it('returns the row with its approval date', async () => {
        const id = await createBlockedEntry();

        const found = await db.findBlocked(id);

        expect(found?.approvedAt).toHaveLength(1);
      });
    });

    describe('when the athlete is ready', () => {
      it('returns null', async () => {
        const id = await createBlockedEntry(CONNECT_COLUMNS[3].columns);

        await expect(db.findBlocked(id)).resolves.toBeNull();
      });
    });
  });

  describe('claimNudge', () => {
    describe('when the previous value matches', () => {
      it('wins once and loses on a stale previous value', async () => {
        const id = await createBlockedEntry();

        await expect(db.claimNudge(id, null, now, staff)).resolves.toBe(true);
        await expect(db.claimNudge(id, null, new Date(now.getTime() + 1), staff)).resolves.toBe(false);
        await expect(db.claimNudge(id, now, new Date(now.getTime() + 1), staff)).resolves.toBe(true);
      });
    });

    describe('when the athlete became ready', () => {
      it('loses the claim', async () => {
        const id = await createBlockedEntry();
        await prisma.athlete.updateMany({ data: CONNECT_COLUMNS[3].columns });

        await expect(db.claimNudge(id, null, now, staff)).resolves.toBe(false);
      });
    });

    describe('when the athlete is banned', () => {
      it('loses the claim', async () => {
        const id = await createBlockedEntry({ isBanned: true });

        await expect(db.claimNudge(id, null, now, staff)).resolves.toBe(false);
      });
    });
  });

  describe('revertNudge', () => {
    describe('when our nudge is still the latest', () => {
      it('restores the previous values', async () => {
        const id = await createBlockedEntry();
        await db.claimNudge(id, null, now, staff);

        await db.revertNudge(id, now, { at: null, by: null });

        const found = await db.findBlocked(id);

        expect(found?.lastNudgedAt).toBeNull();
        expect(found?.lastNudgedBy).toBeNull();
      });
    });

    describe('when another nudge landed', () => {
      it('changes nothing', async () => {
        const id = await createBlockedEntry();
        const later = new Date(now.getTime() + 1_000);
        await db.claimNudge(id, null, later, staff);

        await db.revertNudge(id, now, { at: null, by: null });

        const found = await db.findBlocked(id);

        expect(found?.lastNudgedAt?.getTime()).toBe(later.getTime());
      });
    });
  });
});
