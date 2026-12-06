import { randomUUID } from 'node:crypto';
import type { Athlete, Auction, Prisma } from '@prisma/client';
import type { AthleteId, AuctionId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripeTransferId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createBidder, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { PayoutAuctionsUsecaseDb } from './payout-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const FIVE_MINUTES_MILLIS = 300_000;

function eligibleAthleteInput(): Partial<Prisma.AthleteUncheckedCreateInput> {
  return {
    emailVerifiedAt: new Date(),
    isBanned: false,
    stripeConnectAccountId: `acct_${randomUUID().slice(0, 12)}`,
    stripeConnectDetailsSubmitted: true,
    stripeConnectPayoutsEnabled: true,
  };
}

describe.skipIf(!reachable)('PayoutAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: PayoutAuctionsUsecaseDb;
  let athleteId: AthleteId;
  let auctionId: AuctionId;
  let wonBidId: BidId;

  async function createProofApprovedAuction(athlete: Athlete): Promise<Auction> {
    const raceEntry = await createRaceEntry(prisma, { athleteId: athlete.id });

    return createAuction(prisma, { raceEntryId: raceEntry.id, status: 'CLOSED', outcome: 'PROOF_APPROVED' });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new PayoutAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    const athlete = await createAthlete(prisma, eligibleAthleteInput());
    athleteId = athlete.id as AthleteId;
    const auction = await createProofApprovedAuction(athlete);
    auctionId = auction.id as AuctionId;
    const winner = await createBidder(prisma);
    const won = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: winner.id, amountCents: 10_000, status: 'WON' },
    });
    wonBidId = won.id as BidId;
    await prisma.escrowTransaction.create({
      data: { bidId: won.id, stripePaymentIntentId: `pi_${auction.id}`, type: 'CAPTURED', amountCents: 10_000 },
    });
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when two instances claim at once', () => {
    it('lets exactly one win', async () => {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

      const results = await Promise.all([db.claim(auctionId, now, staleBefore), db.claim(auctionId, now, staleBefore)]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });
  });

  describe('when the lease is older than the stale cutoff', () => {
    it('can be claimed again and counts both attempts', async () => {
      const first = new Date(Date.now() - 2 * FIVE_MINUTES_MILLIS);
      await db.claim(auctionId, first, new Date(first.getTime() - FIVE_MINUTES_MILLIS));
      const now = new Date();

      await expect(db.claim(auctionId, now, new Date(now.getTime() - FIVE_MINUTES_MILLIS))).resolves.toBe(true);

      const target = await db.loadPayout(auctionId);

      expect(target?.attempt).toBe(2);
    });
  });

  describe('when finding due payouts', () => {
    it('returns the proof-approved payout', async () => {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

      await expect(db.findDue(staleBefore, null, 100)).resolves.toContain(auctionId);
    });

    describe('when the athlete email is not verified', () => {
      it('skips the auction', async () => {
        await prisma.athlete.update({ where: { id: athleteId }, data: { emailVerifiedAt: null } });
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findDue(staleBefore, null, 100)).resolves.not.toContain(auctionId);
      });
    });

    describe('when the athlete connect account is not ready', () => {
      it('skips the auction', async () => {
        await prisma.athlete.update({ where: { id: athleteId }, data: { stripeConnectPayoutsEnabled: false } });
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findDue(staleBefore, null, 100)).resolves.not.toContain(auctionId);
      });
    });

    describe('when the athlete is banned', () => {
      it('skips the auction', async () => {
        await prisma.athlete.update({ where: { id: athleteId }, data: { isBanned: true } });
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findDue(staleBefore, null, 100)).resolves.not.toContain(auctionId);
      });
    });

    describe('when the athlete has no connect account', () => {
      it('skips the auction', async () => {
        await prisma.athlete.update({ where: { id: athleteId }, data: { stripeConnectAccountId: null } });
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findDue(staleBefore, null, 100)).resolves.not.toContain(auctionId);
      });
    });

    describe('when the outcome is still awaiting proof', () => {
      it('skips the auction', async () => {
        await prisma.auction.update({ where: { id: auctionId }, data: { outcome: 'AWAITING_PROOF' } });
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findDue(staleBefore, null, 100)).resolves.not.toContain(auctionId);
      });
    });

    describe('when the auction already completed', () => {
      it('skips the auction', async () => {
        await prisma.auction.update({ where: { id: auctionId }, data: { outcome: 'COMPLETED' } });
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findDue(staleBefore, null, 100)).resolves.not.toContain(auctionId);
      });
    });
  });

  describe('when loading a payout', () => {
    it('returns the athlete, the won bid and the captured escrow', async () => {
      const target = await db.loadPayout(auctionId);

      expect(target).toMatchObject({
        auctionId,
        attempt: 0,
        zone: 'LEFT_PEC',
        athlete: { athleteId, emailVerifiedAt: expect.any(Date) },
        wonBid: { bidId: wonBidId, amountCents: 10_000 },
        captured: { paymentIntentId: `pi_${auctionId}`, amountCents: 10_000 },
      });
    });
  });

  describe('when releasing a claim', () => {
    it('makes the auction due again', async () => {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);
      await db.claim(auctionId, now, staleBefore);

      await db.releaseClaim(auctionId);

      await expect(db.findDue(staleBefore, null, 100)).resolves.toContain(auctionId);
    });
  });

  describe('when marked completed twice', () => {
    it('increments the athlete lifetime total exactly once', async () => {
      const input = {
        auctionId,
        athleteId,
        commissionCents: cents(1_500),
        lifetimeIncrementCents: cents(10_000),
        stripeTransferId: stripeTransferId(`tr_${auctionId}`),
        paidOutAt: new Date(),
      };

      await expect(db.markCompleted(input)).resolves.toBe(true);
      await expect(db.markCompleted(input)).resolves.toBe(false);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const athlete = await prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } });

      expect(auction).toMatchObject({
        outcome: 'COMPLETED',
        commissionCents: 1_500,
        stripeTransferId: `tr_${auctionId}`,
        payoutClaimedAt: null,
      });
      expect(auction.paidOutAt).toEqual(input.paidOutAt);
      expect(athlete.lifetimeSponsorshipCents).toBe(10_000);
    });
  });

  describe('when the auction already completed', () => {
    it('is not due', async () => {
      const input = {
        auctionId,
        athleteId,
        commissionCents: cents(1_500),
        lifetimeIncrementCents: cents(10_000),
        stripeTransferId: stripeTransferId(`tr_${auctionId}`),
        paidOutAt: new Date(),
      };
      await db.markCompleted(input);
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

      await expect(db.findDue(staleBefore, null, 100)).resolves.not.toContain(auctionId);
    });
  });
});
