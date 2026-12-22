import type { AuctionId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { cents } from '../../../common/money';
import { stripeConnectAccountId } from '../../../common/stripe-ids';
import { connectStatus } from '../../../connect/connect-status';
import {
  createAthlete,
  createAuction,
  createPayoutReadyAthlete,
  createRaceEntry,
} from '../../../testing/fixture-utilities';
import { OpenAuctionsUsecaseDb } from './open-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_MINUTE_MILLIS = 60_000;

const NOT_READY_ATHLETES = [
  { status: 'NOT_STARTED', columns: {} },
  { status: 'INCOMPLETE', columns: { stripeConnectAccountId: 'acct_incomplete' } },
  {
    status: 'RESTRICTED',
    columns: { stripeConnectAccountId: 'acct_restricted', stripeConnectDetailsSubmitted: true },
  },
] as const;

describe.skipIf(!reachable)('OpenAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: OpenAuctionsUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new OpenAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.athlete.deleteMany();
  });

  async function createReadyAuction(overrides: Parameters<typeof createAuction>[1]): ReturnType<typeof createAuction> {
    const athlete = await createPayoutReadyAthlete(prisma);
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });

    return createAuction(prisma, { ...overrides, raceEntryId: entry.id });
  }

  function dueWindow(now: Date): {
    status: 'SCHEDULED';
    openAt: Date;
    closeAt: Date;
  } {
    return {
      status: 'SCHEDULED',
      openAt: new Date(now.getTime() - ONE_MINUTE_MILLIS),
      closeAt: new Date(now.getTime() + ONE_MINUTE_MILLIS),
    };
  }

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the cursor auction was opened after the first page', () => {
    it('still returns the next due auction', async () => {
      const now = new Date();
      const scheduled = dueWindow(now);
      await createReadyAuction(scheduled);
      await createReadyAuction(scheduled);
      await createReadyAuction(scheduled);
      const everyRow = await db.findDue(now, null, 3);
      const cursor = everyRow[1].auctionId;
      await db.markOpen(cursor, cents(5_000), now);

      const secondPage = await db.findDue(now, cursor, 2);

      expect(secondPage).toHaveLength(1);
      expect(secondPage[0].auctionId).toBe(everyRow[2].auctionId);
    });
  });

  describe.each(NOT_READY_ATHLETES)('when the athlete is not ready for payouts ($status)', ({ columns }) => {
    let auctionId: AuctionId;
    const now = new Date();

    beforeEach(async () => {
      const athlete = await createAthlete(prisma, columns);
      const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
      const auction = await createAuction(prisma, { ...dueWindow(now), raceEntryId: entry.id });
      auctionId = auction.id as AuctionId;
    });

    it('is not returned by findDue', async () => {
      const due = await db.findDue(now, null, 10);

      expect(due).toHaveLength(0);
    });

    it('is not opened by markOpen', async () => {
      const count = await db.markOpen(auctionId, cents(5_000), now);

      expect(count).toBe(0);
    });
  });

  describe('when the athlete is ready for payouts', () => {
    const now = new Date();
    let auctionId: AuctionId;

    beforeEach(async () => {
      const auction = await createReadyAuction(dueWindow(now));
      auctionId = auction.id as AuctionId;
    });

    it('is returned by findDue', async () => {
      const due = await db.findDue(now, null, 10);

      expect(due.map((entry) => entry.auctionId)).toEqual([auctionId]);
    });

    it('is opened by markOpen with the floor price', async () => {
      const count = await db.markOpen(auctionId, cents(5_000), now);
      const row = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(count).toBe(1);
      expect(row.status).toBe('OPEN');
      expect(row.floorPriceCents).toBe(5_000);
    });
  });

  describe('when the athlete becomes ready after the auction was due', () => {
    it('is returned by findDue only after the update', async () => {
      const now = new Date();
      const athlete = await createAthlete(prisma);
      const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
      await createAuction(prisma, { ...dueWindow(now), raceEntryId: entry.id });
      const before = await db.findDue(now, null, 10);
      await prisma.athlete.update({
        where: { id: athlete.id },
        data: {
          stripeConnectAccountId: 'acct_became_ready',
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        },
      });

      const after = await db.findDue(now, null, 10);

      expect(before).toHaveLength(0);
      expect(after).toHaveLength(1);
    });
  });

  describe('when the athlete is ready but banned', () => {
    it('is not returned by findDue', async () => {
      const now = new Date();
      const athlete = await createPayoutReadyAthlete(prisma, { isBanned: true });
      const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
      await createAuction(prisma, { ...dueWindow(now), raceEntryId: entry.id });

      const due = await db.findDue(now, null, 10);

      expect(due).toHaveLength(0);
    });
  });

  describe('equivalence with connectStatus', () => {
    it('opens exactly the athletes connectStatus calls READY', async () => {
      const now = new Date();
      const candidates = [
        await createAthlete(prisma),
        await createAthlete(prisma, { stripeConnectAccountId: 'acct_eq_incomplete' }),
        await createAthlete(prisma, {
          stripeConnectAccountId: 'acct_eq_restricted',
          stripeConnectDetailsSubmitted: true,
        }),
        await createPayoutReadyAthlete(prisma),
      ];

      for (const athlete of candidates) {
        const accountId =
          athlete.stripeConnectAccountId == null ? null : stripeConnectAccountId(athlete.stripeConnectAccountId);
        await prisma.auction.deleteMany();
        const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
        await createAuction(prisma, { ...dueWindow(now), raceEntryId: entry.id });

        const due = await db.findDue(now, null, 10);

        expect(due.length === 1).toBe(connectStatus({ ...athlete, stripeConnectAccountId: accountId }) === 'READY');
      }
    });
  });
});
