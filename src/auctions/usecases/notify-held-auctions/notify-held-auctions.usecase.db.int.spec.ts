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
import { NotifyHeldAuctionsUsecaseDb } from './notify-held-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_MINUTE_MILLIS = 60_000;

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

describe.skipIf(!reachable)('NotifyHeldAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: NotifyHeldAuctionsUsecaseDb;
  const now = new Date();

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new NotifyHeldAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.athlete.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function createHeldEntry(
    athleteOverrides: Partial<Prisma.AthleteUncheckedCreateInput> = {},
    entryOverrides: Partial<Prisma.RaceEntryUncheckedCreateInput> = {},
    auctionOverrides: Partial<Prisma.AuctionUncheckedCreateInput> = {},
  ): Promise<RaceEntryId> {
    const athlete = await createAthlete(prisma, { emailVerifiedAt: now, ...athleteOverrides });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id, ...entryOverrides });

    await createAuction(prisma, {
      raceEntryId: entry.id,
      status: 'SCHEDULED',
      openAt: new Date(now.getTime() - ONE_MINUTE_MILLIS),
      closeAt: new Date(now.getTime() + ONE_MINUTE_MILLIS),
      ...auctionOverrides,
    });

    return raceEntryId(entry.id);
  }

  describe('findHeld', () => {
    describe.each(CONNECT_COLUMNS)('when the athlete connect status is $status', ({ status, columns }) => {
      it('matches the connectStatus helper', async () => {
        const id = await createHeldEntry(columns);
        const athlete = await prisma.athlete.findFirstOrThrow();

        const held = await db.findHeld(now, null, 100);

        expect(
          connectStatus({
            ...athlete,
            stripeConnectAccountId:
              athlete.stripeConnectAccountId == null ? null : stripeConnectAccountId(athlete.stripeConnectAccountId),
          }),
        ).toBe(status);
        expect(held.some((target) => target.raceEntryId === id)).toBe(status !== 'READY');
      });
    });

    describe('when the email is unverified', () => {
      it('returns nothing', async () => {
        await createHeldEntry({ emailVerifiedAt: null });

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the athlete is banned', () => {
      it('returns nothing', async () => {
        await createHeldEntry({ isBanned: true });

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the entry is not verified', () => {
      it('returns nothing', async () => {
        await createHeldEntry({}, { verificationStatus: 'PENDING' });

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the auction window has ended', () => {
      it('returns nothing', async () => {
        await createHeldEntry({}, {}, { closeAt: new Date(now.getTime() - ONE_MINUTE_MILLIS) });

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the auction window has not started', () => {
      it('returns nothing', async () => {
        await createHeldEntry(
          {},
          {},
          {
            openAt: new Date(now.getTime() + ONE_MINUTE_MILLIS),
            closeAt: new Date(now.getTime() + 2 * ONE_MINUTE_MILLIS),
          },
        );

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the auctions are already open', () => {
      it('returns nothing', async () => {
        await createHeldEntry({}, {}, { status: 'OPEN' });

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the entry was already notified', () => {
      it('returns nothing', async () => {
        await createHeldEntry({}, { payoutHoldNotifiedAt: now });

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the entry has several held auctions', () => {
      it('returns the entry once with athlete and race details', async () => {
        const id = await createHeldEntry();

        await createAuction(prisma, {
          raceEntryId: id,
          zone: 'RIGHT_PEC',
          status: 'SCHEDULED',
          openAt: new Date(now.getTime() - ONE_MINUTE_MILLIS),
          closeAt: new Date(now.getTime() + ONE_MINUTE_MILLIS),
        });

        const held = await db.findHeld(now, null, 100);

        expect(held).toHaveLength(1);
        expect(held[0].raceEntryId).toBe(id);
        expect(held[0].raceName).toMatch(/^Race /);
        expect(held[0].athlete.email).toMatch(/@example\.com$/);
      });
    });

    describe('when paging', () => {
      it('continues strictly after the cursor', async () => {
        await createHeldEntry();
        await createHeldEntry();
        await createHeldEntry();

        const first = await db.findHeld(now, null, 2);
        const second = await db.findHeld(now, first[1].raceEntryId, 2);

        expect(first).toHaveLength(2);
        expect(second).toHaveLength(1);
        expect(second[0].raceEntryId > first[1].raceEntryId).toBe(true);
      });
    });
  });

  describe('claim', () => {
    describe('when the athlete became payout ready since the page was read', () => {
      it('loses the claim and leaves the flag unset', async () => {
        const id = await createHeldEntry();

        await prisma.athlete.updateMany({
          data: {
            stripeConnectAccountId: 'acct_ready',
            stripeConnectDetailsSubmitted: true,
            stripeConnectPayoutsEnabled: true,
          },
        });

        await expect(db.claim(id, now)).resolves.toBe(false);

        const stored = await prisma.raceEntry.findUniqueOrThrow({ where: { id } });

        expect(stored.payoutHoldNotifiedAt).toBeNull();
      });
    });

    describe('when claimed twice', () => {
      it('wins once then loses and stores the time', async () => {
        const id = await createHeldEntry();

        await expect(db.claim(id, now)).resolves.toBe(true);
        await expect(db.claim(id, new Date(now.getTime() + 1))).resolves.toBe(false);

        const stored = await prisma.raceEntry.findUniqueOrThrow({ where: { id } });

        expect(stored.payoutHoldNotifiedAt).toEqual(now);
      });

      it('removes the entry from the held set', async () => {
        const id = await createHeldEntry();

        await db.claim(id, now);

        await expect(db.findHeld(now, null, 100)).resolves.toEqual([]);
      });
    });
  });
});
