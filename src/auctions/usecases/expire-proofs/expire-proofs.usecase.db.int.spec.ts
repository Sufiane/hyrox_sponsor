import { randomUUID } from 'node:crypto';
import type { Auction } from '@prisma/client';
import type { AthleteId, AuctionId } from '../../../common/ids';
import { cents } from '../../../common/money';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createBidder, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ExpireProofsUsecaseDb, type MarkExpiredInput } from './expire-proofs.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const FIVE_MINUTES_MILLIS = 300_000;
const TWELVE_HOURS_MILLIS = 43_200_000;

describe.skipIf(!reachable)('ExpireProofsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ExpireProofsUsecaseDb;
  let athleteId: AthleteId;
  let bidderEmail: string;

  async function createAwaitingAuction(
    deadlineAt: Date,
    raceLocalDate: Date = new Date('2026-11-14'),
  ): Promise<Auction> {
    const raceEntry = await createRaceEntry(prisma, { athleteId, raceLocalDate });
    const auction = await createAuction(prisma, {
      raceEntryId: raceEntry.id,
      status: 'CLOSED',
      outcome: 'AWAITING_PROOF',
      proofDeadlineAt: deadlineAt,
    });
    const bidder = await createBidder(prisma);
    bidderEmail = bidder.email;
    const won = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 10_000, status: 'WON' },
    });
    await prisma.escrowTransaction.create({
      data: { bidId: won.id, stripePaymentIntentId: `pi_${auction.id}`, type: 'CAPTURED', amountCents: 10_000 },
    });

    return auction;
  }

  async function claimedInput(auction: Auction): Promise<MarkExpiredInput> {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);
    await db.claim(auction.id as AuctionId, now, staleBefore);
    const target = await db.loadExpireTarget(auction.id as AuctionId);
    const captured = target?.captured;

    return {
      auctionId: auction.id as AuctionId,
      refund:
        target?.wonBid === null || target?.wonBid === undefined || captured === null || captured === undefined
          ? null
          : { bidId: target.wonBid.bidId, paymentIntentId: captured.paymentIntentId, amountCents: cents(9_680) },
      processingFeeCents: cents(320),
      refundCents: cents(9_680),
      athleteId,
      deadlineAt: target?.proofDeadlineAt as Date,
      claimedAt: now,
    };
  }

  async function createProof(auctionId: string, reviewStatus: 'PENDING' | 'REJECTED'): Promise<void> {
    const proof = await prisma.sponsorshipProof.create({
      data: {
        auctionId,
        mediaKey: `sponsorship-proofs/${randomUUID()}/proof.mp4`,
        mediaKind: 'VIDEO',
        contentType: 'video/mp4',
        sizeBytes: 52_428_800,
        reviewStatus,
      },
    });

    if (reviewStatus === 'REJECTED') {
      await prisma.sponsorshipProof.update({ where: { id: proof.id }, data: { rejectionReason: 'not compliant' } });
    }
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ExpireProofsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.dispute.deleteMany();
    await prisma.sponsorshipProof.deleteMany();
    await prisma.trustScoreEvent.deleteMany();
    await prisma.strike.deleteMany();
    await prisma.escrowTransaction.deleteMany();
    await prisma.raceResult.deleteMany();
    await prisma.bid.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.zoneFloorPrice.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.emailVerificationToken.deleteMany();
    await prisma.race.deleteMany();
    await prisma.athlete.deleteMany();
    await prisma.bidder.deleteMany();
    await prisma.stripeWebhookEvent.deleteMany();

    const athlete = await createAthlete(prisma);
    athleteId = athlete.id as AthleteId;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when finding expirable auctions', () => {
    it('includes an auction with no proof past its deadline', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

      await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.toContainEqual(
        expect.objectContaining({
          auctionId: auction.id as AuctionId,
          attempt: 0,
          athlete: expect.objectContaining({ athleteId }),
          bidder: expect.objectContaining({ email: bidderEmail }),
        }),
      );
    });

    it('includes an auction with a rejected proof past its deadline', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
      await createProof(auction.id, 'REJECTED');
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

      await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.toContainEqual(
        expect.objectContaining({ auctionId: auction.id as AuctionId }),
      );
    });

    describe('when the auction has a pending proof', () => {
      it('skips it', async () => {
        const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
        await createProof(auction.id, 'PENDING');
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.not.toContainEqual(
          expect.objectContaining({ auctionId: auction.id as AuctionId }),
        );
      });
    });

    describe('when the auction deadline is extended into the future', () => {
      it('skips it', async () => {
        const auction = await createAwaitingAuction(new Date(Date.now() + TWELVE_HOURS_MILLIS));
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.not.toContainEqual(
          expect.objectContaining({ auctionId: auction.id as AuctionId }),
        );
      });
    });

    describe('when the auction outcome is not awaiting proof', () => {
      it('skips it', async () => {
        const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
        await prisma.auction.update({ where: { id: auction.id }, data: { outcome: 'PROOF_APPROVED' } });
        const now = new Date();
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.not.toContainEqual(
          expect.objectContaining({ auctionId: auction.id as AuctionId }),
        );
      });
    });

    describe('when the auction lease is held by another instance', () => {
      it('skips it', async () => {
        const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
        const now = new Date();
        await prisma.auction.update({ where: { id: auction.id }, data: { expiryClaimedAt: now } });
        const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

        await expect(db.findExpirable(now, staleBefore, null, 100)).resolves.not.toContainEqual(
          expect.objectContaining({ auctionId: auction.id as AuctionId }),
        );
      });
    });
  });

  describe('when two instances claim at once', () => {
    it('lets exactly one win', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);

      const results = await Promise.all([
        db.claim(auction.id as AuctionId, now, staleBefore),
        db.claim(auction.id as AuctionId, now, staleBefore),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });
  });

  describe('when finding remindable auctions', () => {
    it('includes a deadline twelve hours out and excludes a past deadline', async () => {
      const now = new Date();
      const soon = await createAwaitingAuction(new Date(now.getTime() + TWELVE_HOURS_MILLIS), new Date('2026-11-14'));
      const past = await createAwaitingAuction(new Date(now.getTime() - FIVE_MINUTES_MILLIS), new Date('2026-11-15'));
      const far = await createAwaitingAuction(
        new Date(now.getTime() + 2 * TWELVE_HOURS_MILLIS),
        new Date('2026-11-16'),
      );
      const remindBefore = new Date(now.getTime() + TWELVE_HOURS_MILLIS);

      const targets = await db.findRemindable(now, remindBefore, null, 100);

      expect(targets).toContainEqual(expect.objectContaining({ auctionId: soon.id as AuctionId }));
      expect(targets).not.toContainEqual(expect.objectContaining({ auctionId: past.id as AuctionId }));
      expect(targets).not.toContainEqual(expect.objectContaining({ auctionId: far.id as AuctionId }));
    });

    describe('when the auction has a pending proof', () => {
      it('skips it', async () => {
        const now = new Date();
        const auction = await createAwaitingAuction(new Date(now.getTime() + TWELVE_HOURS_MILLIS));
        await createProof(auction.id, 'PENDING');
        const remindBefore = new Date(now.getTime() + TWELVE_HOURS_MILLIS);

        await expect(db.findRemindable(now, remindBefore, null, 100)).resolves.not.toContainEqual(
          expect.objectContaining({ auctionId: auction.id as AuctionId }),
        );
      });
    });

    describe('when the reminder was already claimed', () => {
      it('skips it', async () => {
        const now = new Date();
        const auction = await createAwaitingAuction(new Date(now.getTime() + TWELVE_HOURS_MILLIS));
        const remindBefore = new Date(now.getTime() + TWELVE_HOURS_MILLIS);
        await db.claimReminder(auction.id as AuctionId, now);

        await expect(db.findRemindable(now, remindBefore, null, 100)).resolves.not.toContainEqual(
          expect.objectContaining({ auctionId: auction.id as AuctionId }),
        );
      });
    });
  });

  describe('when claiming a reminder twice', () => {
    it('lets exactly one win', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() + TWELVE_HOURS_MILLIS));
      const now = new Date();

      const results = await Promise.all([
        db.claimReminder(auction.id as AuctionId, now),
        db.claimReminder(auction.id as AuctionId, now),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
    });
  });

  describe('when marked expired twice', () => {
    it('writes one refunded row, one strike and one outcome flip', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
      const input = await claimedInput(auction);

      await expect(db.markExpired(input)).resolves.toEqual({ moved: true, ban: null });
      await expect(db.markExpired(input)).resolves.toEqual({ moved: false });

      const expired = await prisma.auction.findUniqueOrThrow({ where: { id: auction.id } });
      const refunded = await prisma.escrowTransaction.findMany({
        where: { stripePaymentIntentId: `pi_${auction.id}`, type: 'REFUNDED' },
      });
      const strikes = await prisma.strike.findMany({ where: { triggeringAuctionId: auction.id } });

      expect(expired).toMatchObject({ outcome: 'FORFEITED_FEE', processingFeeCents: 320, expiryClaimedAt: null });
      expect(refunded).toHaveLength(1);
      expect(refunded[0]).toMatchObject({ amountCents: 9_680 });
      expect(strikes).toHaveLength(1);
      expect(strikes[0]).toMatchObject({ athleteId, reason: 'proof_missed_deadline' });
    });

    it('updates the athlete strike count through the recorder', async () => {
      const input = await claimedInput(await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS)));

      await db.markExpired(input);

      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        strikeCount: 1,
        isBanned: false,
      });
    });
  });

  describe('when the expiry is the third active strike', () => {
    it('bans the athlete and revokes refresh tokens', async () => {
      await prisma.strike.createMany({
        data: [
          { athleteId, reason: 'proof_missed_deadline' },
          { athleteId, reason: 'proof_missed_deadline' },
        ],
      });
      await prisma.athlete.update({ where: { id: athleteId }, data: { strikeCount: 2 } });
      await prisma.refreshToken.create({
        data: { athleteId, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + TWELVE_HOURS_MILLIS) },
      });
      const input = await claimedInput(await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS)));

      await expect(db.markExpired(input)).resolves.toEqual({
        moved: true,
        ban: { bannedAt: expect.any(Date), activeCount: 3 },
      });

      await expect(prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } })).resolves.toMatchObject({
        strikeCount: 3,
        isBanned: true,
      });
      await expect(prisma.refreshToken.count({ where: { athleteId, revokedAt: null } })).resolves.toBe(0);
    });
  });

  describe('when the recorder throws', () => {
    it('rolls back the outcome flip, the refund row and the strike together', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
      const input = await claimedInput(auction);

      await expect(db.markExpired({ ...input, athleteId: 'missing-athlete' as AthleteId })).rejects.toThrow(
        'athlete_not_found',
      );

      const unchanged = await prisma.auction.findUniqueOrThrow({ where: { id: auction.id } });
      const refunded = await prisma.escrowTransaction.count({ where: { type: 'REFUNDED' } });
      const strikes = await prisma.strike.count({ where: { triggeringAuctionId: auction.id } });

      expect(unchanged).toMatchObject({ outcome: 'AWAITING_PROOF', processingFeeCents: null });
      expect(refunded).toBe(0);
      expect(strikes).toBe(0);
    });
  });

  describe('when the deadline changed between claim and commit', () => {
    it('blocks the commit', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);
      await db.claim(auction.id as AuctionId, now, staleBefore);
      const target = await db.loadExpireTarget(auction.id as AuctionId);
      const extended = new Date(Date.now() + TWELVE_HOURS_MILLIS);
      await prisma.auction.update({ where: { id: auction.id }, data: { proofDeadlineAt: extended } });

      const input = {
        auctionId: auction.id as AuctionId,
        refund: null,
        processingFeeCents: cents(320),
        refundCents: cents(9_680),
        athleteId,
        deadlineAt: target?.proofDeadlineAt as Date,
        claimedAt: now,
      };

      await expect(db.markExpired(input)).resolves.toEqual({ moved: false });

      const unchanged = await prisma.auction.findUniqueOrThrow({ where: { id: auction.id } });
      const strikes = await prisma.strike.findMany({ where: { triggeringAuctionId: auction.id } });

      expect(unchanged.outcome).toBe('AWAITING_PROOF');
      expect(strikes).toHaveLength(0);
    });
  });

  describe('when the target is loaded by id', () => {
    it('returns the won bid, captured escrow and bidder', async () => {
      const auction = await createAwaitingAuction(new Date(Date.now() - FIVE_MINUTES_MILLIS));

      await expect(db.loadExpireTarget(auction.id as AuctionId)).resolves.toMatchObject({
        auctionId: auction.id as AuctionId,
        athlete: { athleteId },
        bidder: { email: bidderEmail },
        wonBid: { amountCents: 10_000 },
        captured: { paymentIntentId: `pi_${auction.id}`, amountCents: 10_000 },
      });
    });

    it('returns null for a missing auction', async () => {
      await expect(db.loadExpireTarget('auction-missing' as AuctionId)).resolves.toBeNull();
    });
  });
});
