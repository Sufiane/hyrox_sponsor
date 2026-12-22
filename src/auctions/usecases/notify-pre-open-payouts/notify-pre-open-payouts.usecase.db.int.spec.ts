import type { Prisma } from '@prisma/client';
import { raceEntryId, type RaceEntryId } from '../../../common/ids';
import { stripeConnectAccountId } from '../../../common/stripe-ids';
import { connectStatus } from '../../../connect/connect-status';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { NotifyPreOpenPayoutsUsecaseDb } from './notify-pre-open-payouts.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const HOUR_MILLIS = 3_600_000;

const CONNECT_COLUMNS = [
  { status: 'NOT_STARTED', columns: {} },
  { status: 'INCOMPLETE', columns: { stripeConnectAccountId: 'acct_incomplete' } },
  {
    status: 'RESTRICTED',
    columns: { stripeConnectAccountId: 'acct_restricted', stripeConnectDetailsSubmitted: true },
  },
  {
    status: 'READY',
    columns: {
      stripeConnectAccountId: 'acct_ready',
      stripeConnectDetailsSubmitted: true,
      stripeConnectPayoutsEnabled: true,
    },
  },
] as const;

describe.skipIf(!reachable)('NotifyPreOpenPayoutsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: NotifyPreOpenPayoutsUsecaseDb;
  const now = new Date();

  function hoursFromNow(hours: number): Date {
    return new Date(now.getTime() + hours * HOUR_MILLIS);
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new NotifyPreOpenPayoutsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.athlete.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function createDueEntry(
    athleteOverrides: Partial<Prisma.AthleteUncheckedCreateInput> = {},
    entryOverrides: Partial<Prisma.RaceEntryUncheckedCreateInput> = {},
    auctionOverrides: Partial<Prisma.AuctionUncheckedCreateInput> = {},
  ): Promise<RaceEntryId> {
    const athlete = await createAthlete(prisma, { emailVerifiedAt: now, ...athleteOverrides });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id, ...entryOverrides });

    await createAuction(prisma, {
      raceEntryId: entry.id,
      status: 'SCHEDULED',
      openAt: hoursFromNow(40),
      closeAt: hoursFromNow(40 + 168),
      ...auctionOverrides,
    });

    return raceEntryId(entry.id);
  }

  describe('findDue', () => {
    describe.each(CONNECT_COLUMNS)('when the athlete connect status is $status', ({ status, columns }) => {
      it('matches the connectStatus helper', async () => {
        const id = await createDueEntry(columns);
        const athlete = await prisma.athlete.findFirstOrThrow();

        const due = await db.findDue(now, null, 100);

        expect(
          connectStatus({
            ...athlete,
            stripeConnectAccountId:
              athlete.stripeConnectAccountId == null ? null : stripeConnectAccountId(athlete.stripeConnectAccountId),
          }),
        ).toBe(status);
        expect(due.some((target) => target.raceEntryId === id)).toBe(status !== 'READY');
      });
    });

    describe('when the email is unverified', () => {
      it('returns nothing', async () => {
        await createDueEntry({ emailVerifiedAt: null });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the athlete is banned', () => {
      it('returns nothing', async () => {
        await createDueEntry({ isBanned: true });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the entry is not verified', () => {
      it.each(['PENDING', 'REJECTED'] as const)('returns nothing for %s', async (verificationStatus) => {
        await createDueEntry({}, { verificationStatus });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the auction opens inside the lead window', () => {
      it('returns the entry with its opening instant', async () => {
        const id = await createDueEntry({}, {}, { openAt: hoursFromNow(47) });

        const due = await db.findDue(now, null, 100);

        expect(due).toHaveLength(1);
        expect(due[0].raceEntryId).toBe(id);
        expect(due[0].opensAt).toEqual(hoursFromNow(47));
        expect(due[0].raceName).toMatch(/^Race /);
        expect(due[0].athlete.email).toMatch(/@example\.com$/);
      });
    });

    describe('when the auction opens exactly at the end of the lead window', () => {
      it('returns the entry', async () => {
        await createDueEntry({}, {}, { openAt: hoursFromNow(48) });

        await expect(db.findDue(now, null, 100)).resolves.toHaveLength(1);
      });
    });

    describe('when the auction opens after the lead window', () => {
      it('returns nothing', async () => {
        await createDueEntry({}, {}, { openAt: hoursFromNow(49) });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the auction opens exactly now', () => {
      it('returns nothing', async () => {
        await createDueEntry({}, {}, { openAt: now });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the auction should already have opened', () => {
      it('returns nothing', async () => {
        await createDueEntry({}, {}, { openAt: hoursFromNow(-1) });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe.each(['OPEN', 'CLOSED'] as const)('when the auction is %s', (auctionStatus) => {
      it('returns nothing', async () => {
        await createDueEntry({}, {}, { status: auctionStatus });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the entry was already nudged', () => {
      it('returns nothing', async () => {
        await createDueEntry({}, { payoutPreOpenNudgedAt: now });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the entry has several auctions in the window', () => {
      it('returns the entry once with the earliest opening instant', async () => {
        const id = await createDueEntry({}, {}, { openAt: hoursFromNow(30) });

        await createAuction(prisma, {
          raceEntryId: id,
          zone: 'RIGHT_PEC',
          status: 'SCHEDULED',
          openAt: hoursFromNow(10),
          closeAt: hoursFromNow(200),
        });

        const due = await db.findDue(now, null, 100);

        expect(due).toHaveLength(1);
        expect(due[0].opensAt).toEqual(hoursFromNow(10));
      });
    });

    describe('when paging', () => {
      it('continues strictly after the cursor', async () => {
        await createDueEntry();
        await createDueEntry();
        await createDueEntry();

        const first = await db.findDue(now, null, 2);
        const second = await db.findDue(now, first[1].raceEntryId, 2);

        expect(first).toHaveLength(2);
        expect(second).toHaveLength(1);
        expect(second[0].raceEntryId > first[1].raceEntryId).toBe(true);
      });
    });
  });

  describe('claim', () => {
    describe('when the athlete became payout ready since the page was read', () => {
      it('loses the claim and leaves the flag unset', async () => {
        const id = await createDueEntry();

        await prisma.athlete.updateMany({
          data: {
            stripeConnectAccountId: 'acct_ready',
            stripeConnectDetailsSubmitted: true,
            stripeConnectPayoutsEnabled: true,
          },
        });

        await expect(db.claim(id, now)).resolves.toBe(false);

        const stored = await prisma.raceEntry.findUniqueOrThrow({ where: { id } });

        expect(stored.payoutPreOpenNudgedAt).toBeNull();
      });
    });

    describe('when the auctions opened since the page was read', () => {
      it('loses the claim', async () => {
        const id = await createDueEntry();

        await prisma.auction.updateMany({ data: { status: 'OPEN' } });

        await expect(db.claim(id, now)).resolves.toBe(false);
      });
    });

    describe('when claimed twice', () => {
      it('wins once then loses and stores the time', async () => {
        const id = await createDueEntry();

        await expect(db.claim(id, now)).resolves.toBe(true);
        await expect(db.claim(id, new Date(now.getTime() + 1))).resolves.toBe(false);

        const stored = await prisma.raceEntry.findUniqueOrThrow({ where: { id } });

        expect(stored.payoutPreOpenNudgedAt).toEqual(now);
      });

      it('removes the entry from the due set', async () => {
        const id = await createDueEntry();

        await db.claim(id, now);

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });
  });
});
