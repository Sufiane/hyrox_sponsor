import { randomUUID } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { athleteId as toAthleteId, type AthleteId } from '../../../common/ids';
import { NotifyBlockedPayoutsUsecaseDb } from '../../../auctions/usecases/notify-blocked-payouts/notify-blocked-payouts.usecase.db';
import { NotifyHeldAuctionsUsecaseDb } from '../../../auctions/usecases/notify-held-auctions/notify-held-auctions.usecase.db';
import type { PrismaService } from '../../../prisma/prisma.service';
import {
  createAthlete,
  createAuction,
  createPayoutReadyAthlete,
  createRaceEntry,
} from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ListPayoutHoldsUsecaseDb } from './list-payout-holds.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const DAY = 86_400_000;

describe.skipIf(!reachable)('ListPayoutHoldsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ListPayoutHoldsUsecaseDb;
  const now = new Date();

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ListPayoutHoldsUsecaseDb(prisma);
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

  async function addAuction(
    entryId: string,
    overrides: Partial<Prisma.AuctionUncheckedCreateInput> = {},
    reviewedAgo: number | null = null,
  ): Promise<string> {
    const auction = await createAuction(prisma, { raceEntryId: entryId, ...overrides });

    if (reviewedAgo !== null) {
      await prisma.sponsorshipProof.create({
        data: {
          auctionId: auction.id,
          mediaKey: `sponsorship-proofs/${randomUUID()}/proof.mp4`,
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
          sizeBytes: 52_428_800,
          reviewStatus: 'APPROVED',
          reviewedAt: new Date(now.getTime() - reviewedAgo),
        },
      });
    }

    return auction.id;
  }

  function createEntryOn(athleteId: AthleteId, day: number): ReturnType<typeof createRaceEntry> {
    return createRaceEntry(prisma, { athleteId, raceLocalDate: new Date(Date.UTC(2027, 2, day)) });
  }

  async function unreadyAthlete(overrides: Partial<Prisma.AthleteUncheckedCreateInput> = {}): Promise<AthleteId> {
    const athlete = await createAthlete(prisma, { emailVerifiedAt: now, ...overrides });

    return toAthleteId(athlete.id);
  }

  const heldWindow = {
    status: 'SCHEDULED',
    openAt: new Date(now.getTime() - DAY),
    closeAt: new Date(now.getTime() + DAY),
  } as const;
  const approvedWindow = { status: 'CLOSED', outcome: 'PROOF_APPROVED' } as const;

  async function heldAuctionIds(athleteId: AthleteId): Promise<string[]> {
    const entries = await db.findHeldEntries(athleteId, now);

    return entries.map((entry) => entry.raceEntryId);
  }

  describe('findHeldEntries', () => {
    describe('when a scheduled auction is past its open time and before its close time', () => {
      it('includes the entry with the auction row', async () => {
        const athleteId = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, heldWindow);

        await expect(db.findHeldEntries(athleteId, now)).resolves.toEqual([
          expect.objectContaining({
            raceEntryId: entry.id,
            auctions: [expect.objectContaining({ status: 'SCHEDULED', reviewedAt: null })],
          }),
        ]);
      });
    });

    describe('when a scheduled auction has not reached its open time', () => {
      it('excludes it', async () => {
        const athleteId = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, {
          ...heldWindow,
          openAt: new Date(now.getTime() + DAY),
          closeAt: new Date(now.getTime() + 2 * DAY),
        });

        await expect(heldAuctionIds(athleteId)).resolves.toEqual([]);
      });
    });

    describe('when a scheduled auction is past its close time', () => {
      it('excludes it', async () => {
        const athleteId = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, {
          ...heldWindow,
          openAt: new Date(now.getTime() - 3 * DAY),
          closeAt: new Date(now.getTime() - DAY),
        });

        await expect(heldAuctionIds(athleteId)).resolves.toEqual([]);
      });
    });

    describe('when the auction is open', () => {
      it('excludes it', async () => {
        const athleteId = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, { status: 'OPEN' });

        await expect(heldAuctionIds(athleteId)).resolves.toEqual([]);
      });
    });

    describe('when the auction is closed and awaiting proof', () => {
      it('excludes it', async () => {
        const athleteId = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, { status: 'CLOSED', outcome: 'AWAITING_PROOF' });

        await expect(heldAuctionIds(athleteId)).resolves.toEqual([]);
      });
    });

    describe('when the auction is closed with an approved proof', () => {
      it('includes the entry with the reviewed date', async () => {
        const athleteId = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, approvedWindow, 2 * DAY);

        await expect(db.findHeldEntries(athleteId, now)).resolves.toEqual([
          expect.objectContaining({
            raceEntryId: entry.id,
            auctions: [
              expect.objectContaining({
                outcome: 'PROOF_APPROVED',
                reviewedAt: new Date(now.getTime() - 2 * DAY),
              }),
            ],
          }),
        ]);
      });
    });

    describe('when the athlete is banned', () => {
      it('excludes the entry', async () => {
        const athleteId = await unreadyAthlete({ isBanned: true });
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, heldWindow);

        await expect(heldAuctionIds(athleteId)).resolves.toEqual([]);
      });
    });

    describe('when the entry belongs to another athlete', () => {
      it('excludes it', async () => {
        const athleteId = await unreadyAthlete();
        const other = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId: other });

        await addAuction(entry.id, heldWindow);

        await expect(heldAuctionIds(athleteId)).resolves.toEqual([]);
      });
    });

    describe('when the athlete is payout ready', () => {
      it('returns no entries', async () => {
        const athlete = await createPayoutReadyAthlete(prisma, { emailVerifiedAt: now });
        const entry = await createRaceEntry(prisma, { athleteId: athlete.id });

        await addAuction(entry.id, heldWindow);

        await expect(heldAuctionIds(toAthleteId(athlete.id))).resolves.toEqual([]);
      });
    });

    describe('when the athlete finishes payout setup after the auctions were held', () => {
      it('stops returning the entry', async () => {
        const athleteId = await unreadyAthlete();
        const entry = await createRaceEntry(prisma, { athleteId });

        await addAuction(entry.id, heldWindow);
        await expect(heldAuctionIds(athleteId)).resolves.toEqual([entry.id]);

        await prisma.athlete.update({
          where: { id: athleteId },
          data: {
            stripeConnectAccountId: `acct_${athleteId}`,
            stripeConnectDetailsSubmitted: true,
            stripeConnectPayoutsEnabled: true,
          },
        });

        await expect(heldAuctionIds(athleteId)).resolves.toEqual([]);
      });
    });
  });

  describe('loadReadiness', () => {
    describe('when the athlete has a Connect account', () => {
      it('returns the stored columns', async () => {
        const athlete = await createPayoutReadyAthlete(prisma);

        await expect(db.loadReadiness(toAthleteId(athlete.id))).resolves.toEqual({
          stripeConnectAccountId: athlete.stripeConnectAccountId,
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        });
      });
    });

    describe('when the athlete does not exist', () => {
      it('returns null', async () => {
        await expect(db.loadReadiness(toAthleteId('missing'))).resolves.toBeNull();
      });
    });
  });

  describe('equivalence with the notifiers', () => {
    describe('when the same fixtures run through the held-auctions notifier', () => {
      it('finds the same held entries', async () => {
        const athleteId = await unreadyAthlete();
        const heldEntry = await createEntryOn(athleteId, 10);
        const futureEntry = await createEntryOn(athleteId, 11);
        const lateEntry = await createEntryOn(athleteId, 12);
        const openEntry = await createEntryOn(athleteId, 13);

        await addAuction(heldEntry.id, heldWindow);
        await addAuction(futureEntry.id, {
          ...heldWindow,
          openAt: new Date(now.getTime() + DAY),
          closeAt: new Date(now.getTime() + 2 * DAY),
        });
        await addAuction(lateEntry.id, {
          ...heldWindow,
          openAt: new Date(now.getTime() - 3 * DAY),
          closeAt: new Date(now.getTime() - DAY),
        });
        await addAuction(openEntry.id, { status: 'OPEN' });

        const notified = await new NotifyHeldAuctionsUsecaseDb(prisma).findHeld(now, null, 100);
        const listed = await db.findHeldEntries(athleteId, now);

        expect(listed.map((entry) => entry.raceEntryId).sort()).toEqual(
          notified.map((target) => target.raceEntryId).sort(),
        );
        expect(listed.map((entry) => entry.raceEntryId)).toEqual([heldEntry.id]);
      });
    });

    describe('when the same fixtures run through the blocked-payouts notifier', () => {
      it('finds the same awaiting-payout entries', async () => {
        const athleteId = await unreadyAthlete();
        const approvedEntry = await createEntryOn(athleteId, 10);
        const pendingEntry = await createEntryOn(athleteId, 11);

        await addAuction(approvedEntry.id, approvedWindow, 2 * DAY);
        await addAuction(pendingEntry.id, { status: 'CLOSED', outcome: 'AWAITING_PROOF' });

        const due = await new NotifyBlockedPayoutsUsecaseDb(prisma).findDue(now, null, 100);
        const listed = await db.findHeldEntries(athleteId, now);

        expect(listed.map((entry) => entry.raceEntryId).sort()).toEqual(due.map((target) => target.raceEntryId).sort());
        expect(listed.map((entry) => entry.raceEntryId)).toEqual([approvedEntry.id]);
      });
    });
  });
});
