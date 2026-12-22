import { randomUUID } from 'node:crypto';
import type { AuctionOutcome, BodyZone, Prisma } from '@prisma/client';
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
import { NotifyBlockedPayoutsUsecaseDb } from './notify-blocked-payouts.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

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

describe.skipIf(!reachable)('NotifyBlockedPayoutsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: NotifyBlockedPayoutsUsecaseDb;
  const now = new Date();

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new NotifyBlockedPayoutsUsecaseDb(prisma);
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

  async function addApprovedAuction(
    entryId: string,
    zone: BodyZone,
    approvedAgo: number,
    outcome: AuctionOutcome = 'PROOF_APPROVED',
  ): Promise<string> {
    const auction = await createAuction(prisma, { raceEntryId: entryId, zone, status: 'CLOSED', outcome });

    await prisma.sponsorshipProof.create({
      data: {
        auctionId: auction.id,
        mediaKey: `sponsorship-proofs/${randomUUID()}/proof.mp4`,
        mediaKind: 'VIDEO',
        contentType: 'video/mp4',
        sizeBytes: 52_428_800,
        reviewStatus: 'APPROVED',
        reviewedAt: new Date(now.getTime() - approvedAgo),
      },
    });

    return auction.id;
  }

  async function createBlockedEntry(
    approvedAgo: number,
    sent = 0,
    athleteOverrides: Partial<Prisma.AthleteUncheckedCreateInput> = {},
    outcome: AuctionOutcome = 'PROOF_APPROVED',
  ): Promise<RaceEntryId> {
    const athlete = await createAthlete(prisma, { emailVerifiedAt: now, ...athleteOverrides });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id, payoutRemindersSent: sent });

    await addApprovedAuction(entry.id, 'LEFT_PEC', approvedAgo, outcome);

    return raceEntryId(entry.id);
  }

  describe('findDue', () => {
    describe.each(CONNECT_COLUMNS)('when the athlete connect status is $status', ({ status, columns }) => {
      it('matches the connectStatus helper', async () => {
        const id = await createBlockedEntry(2 * DAY, 0, columns);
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

    describe('when the athlete is banned', () => {
      it('returns nothing', async () => {
        await createBlockedEntry(2 * DAY, 0, { isBanned: true });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when the email is unverified', () => {
      it('returns nothing', async () => {
        await createBlockedEntry(2 * DAY, 0, { emailVerifiedAt: null });

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe.each(['COMPLETED', 'AWAITING_PROOF', 'NO_SALE'] as const)('when the auction outcome is %s', (outcome) => {
      it('returns nothing', async () => {
        await createBlockedEntry(2 * DAY, 0, {}, outcome);

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when nothing was sent', () => {
      describe('and the approval is 23 hours old', () => {
        it('returns nothing', async () => {
          await createBlockedEntry(23 * HOUR);

          await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
        });
      });

      describe('and the approval is 25 hours old', () => {
        it('returns the entry', async () => {
          const id = await createBlockedEntry(25 * HOUR);

          const due = await db.findDue(now, null, 100);

          expect(due.map((target) => target.raceEntryId)).toEqual([id]);
        });
      });
    });

    describe('when one reminder was sent', () => {
      describe('and the approval is 6 days old', () => {
        it('returns nothing', async () => {
          await createBlockedEntry(6 * DAY, 1);

          await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
        });
      });

      describe('and the approval is 8 days old', () => {
        it('returns the entry with its counter', async () => {
          await createBlockedEntry(8 * DAY, 1);

          const due = await db.findDue(now, null, 100);

          expect(due.map((target) => target.sent)).toEqual([1]);
        });
      });
    });

    describe('when three reminders were sent', () => {
      it('returns nothing however old the approval is', async () => {
        await createBlockedEntry(90 * DAY, 3);

        await expect(db.findDue(now, null, 100)).resolves.toEqual([]);
      });
    });

    describe('when two zones were approved on different days', () => {
      it('returns one row with both approval dates and the count', async () => {
        const id = await createBlockedEntry(3 * DAY);
        await addApprovedAuction(id, 'RIGHT_PEC', DAY + HOUR);

        const due = await db.findDue(now, null, 100);

        expect(due).toHaveLength(1);
        expect(due[0].waitingCount).toBe(2);
        expect(due[0].approvedAt).toHaveLength(2);
      });
    });

    describe('when paging with a limit of one', () => {
      it('walks the entries by id', async () => {
        await createBlockedEntry(2 * DAY);
        await createBlockedEntry(2 * DAY);

        const first = await db.findDue(now, null, 1);
        const second = await db.findDue(now, first[0].raceEntryId, 1);

        expect(first).toHaveLength(1);
        expect(second).toHaveLength(1);
        expect(second[0].raceEntryId).not.toBe(first[0].raceEntryId);
      });
    });
  });

  describe('claim', () => {
    describe('when the counter holds the expected value', () => {
      it('wins once and loses the repeat', async () => {
        const id = await createBlockedEntry(2 * DAY);

        await expect(db.claim(id, 0, 1)).resolves.toBe(true);
        await expect(db.claim(id, 0, 1)).resolves.toBe(false);
      });

      it('sets the supplied counter value', async () => {
        const id = await createBlockedEntry(8 * DAY);

        await db.claim(id, 0, 2);

        const entry = await prisma.raceEntry.findUniqueOrThrow({ where: { id } });

        expect(entry.payoutRemindersSent).toBe(2);
      });
    });

    describe('when the athlete became payout-ready', () => {
      it('loses', async () => {
        const id = await createBlockedEntry(2 * DAY);

        await prisma.athlete.updateMany({
          data: {
            stripeConnectAccountId: 'acct_ready',
            stripeConnectDetailsSubmitted: true,
            stripeConnectPayoutsEnabled: true,
          },
        });

        await expect(db.claim(id, 0, 1)).resolves.toBe(false);
      });
    });

    describe('when the auction moved to COMPLETED', () => {
      it('loses', async () => {
        const id = await createBlockedEntry(2 * DAY);

        await prisma.auction.updateMany({ data: { outcome: 'COMPLETED' } });

        await expect(db.claim(id, 0, 1)).resolves.toBe(false);
      });
    });
  });
});
