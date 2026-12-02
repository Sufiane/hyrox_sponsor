import type { AuctionId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const FIVE_MINUTES_MILLIS = 300_000;

describe.skipIf(!reachable)('SettleAuctionsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: SettleAuctionsUsecaseDb;
  let auctionId: AuctionId;
  let wonBidId: BidId;
  let lostBidId: BidId;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new SettleAuctionsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    const auction = await createAuction(prisma, {
      status: 'CLOSED',
      outcome: 'PAYMENT_PENDING',
      closeAt: new Date(Date.now() - 60_000),
    });
    auctionId = auction.id as AuctionId;
    const winner = await createBidder(prisma, {
      stripeCustomerId: `cus_${auction.id}`,
      defaultPaymentMethodId: 'pm_1',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
    const loser = await createBidder(prisma);
    const lost = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: loser.id, amountCents: 4_000, status: 'LOST' },
    });
    const won = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: winner.id, amountCents: 5_000, status: 'WON' },
    });
    wonBidId = won.id as BidId;
    lostBidId = lost.id as BidId;
    await prisma.escrowTransaction.create({
      data: { bidId: lost.id, stripePaymentIntentId: `pi_lost_${auction.id}`, type: 'AUTHORIZED', amountCents: 4_000 },
    });
    await prisma.escrowTransaction.create({
      data: { bidId: won.id, stripePaymentIntentId: `pi_won_${auction.id}`, type: 'AUTHORIZED', amountCents: 5_000 },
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
      await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ attempt: 2 });
    });
  });

  describe('when loading a settlement', () => {
    it('finds the winner hold, the card and the unreleased loser', async () => {
      const settlement = await db.loadSettlement(auctionId);

      expect(settlement).toMatchObject({
        winner: { bidId: wonBidId, amountCents: 5_000 },
        card: { paymentMethodId: 'pm_1' },
        hold: { paymentIntentId: `pi_won_${auctionId}` },
        staleHolds: [{ bidId: lostBidId, paymentIntentId: `pi_lost_${auctionId}` }],
      });
    });

    describe('when the winner hold was voided later', () => {
      beforeEach(async () => {
        await prisma.escrowTransaction.create({
          data: { bidId: wonBidId, stripePaymentIntentId: `pi_won_${auctionId}`, type: 'VOIDED', amountCents: 5_000 },
        });
      });

      it('returns no hold', async () => {
        await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ hold: null });
      });
    });
  });

  describe('when marked paid twice', () => {
    it('keeps one CAPTURED row and reports the second write as stale', async () => {
      const paid = {
        auctionId,
        bidId: wonBidId,
        paymentIntentId: stripePaymentIntentId(`pi_won_${auctionId}`),
        amountCents: cents(5_000),
        proofDeadlineAt: new Date('2026-11-16T15:00:00Z'),
      };

      await expect(db.markPaid(paid)).resolves.toBe(true);
      await expect(db.markPaid(paid)).resolves.toBe(false);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.count({ where: { bidId: wonBidId, type: 'CAPTURED' } });

      expect(auction).toMatchObject({ outcome: 'AWAITING_PROOF', settlementClaimedAt: null });
      expect(auction.proofDeadlineAt).toEqual(paid.proofDeadlineAt);
      expect(captured).toBe(1);
    });
  });

  describe('when marked failed with a declined intent', () => {
    it('records FAILED and the outcome', async () => {
      await db.markPaymentFailed({
        auctionId,
        failedCharge: {
          bidId: wonBidId,
          paymentIntentId: stripePaymentIntentId(`pi_new_${auctionId}`),
          amountCents: cents(5_000),
        },
      });

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const failed = await prisma.escrowTransaction.count({ where: { bidId: wonBidId, type: 'FAILED' } });

      expect(auction.outcome).toBe('PAYMENT_FAILED');
      expect(failed).toBe(1);
    });
  });

  describe('when the auction is already settled', () => {
    beforeEach(async () => {
      await prisma.auction.update({ where: { id: auctionId }, data: { outcome: 'AWAITING_PROOF' } });
    });

    it('is not pending', async () => {
      const now = new Date();

      await expect(db.findPending(now, null, 100)).resolves.not.toContain(auctionId);
    });
  });

  describe('when paging after an auction that was claimed meanwhile', () => {
    let pendingIds: AuctionId[];

    beforeEach(async () => {
      await prisma.auction.updateMany({ where: { outcome: 'PAYMENT_PENDING' }, data: { outcome: 'AWAITING_PROOF' } });
      const created = await Promise.all(
        [1, 2, 3].map(() => createAuction(prisma, { status: 'CLOSED', outcome: 'PAYMENT_PENDING' })),
      );
      pendingIds = created.map((auction) => auction.id as AuctionId).sort();
    });

    it('returns the two auctions after it', async () => {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - FIVE_MINUTES_MILLIS);
      const [first, second, third] = pendingIds;
      await db.claim(first, now, staleBefore);

      await expect(db.findPending(staleBefore, first, 100)).resolves.toEqual([second, third]);
    });
  });

  describe('loadNotificationContext', () => {
    describe('when the auction has a winning bid', () => {
      it('returns recipients, amount and race details', async () => {
        const context = await db.loadNotificationContext(auctionId);
        const entry = await prisma.auction.findUniqueOrThrow({
          where: { id: auctionId },
          include: { raceEntry: { include: { race: true, athlete: true } } },
        });
        const winner = await prisma.bid.findUniqueOrThrow({ where: { id: wonBidId }, include: { bidder: true } });

        expect(context).toMatchObject({
          auctionId,
          amountCents: 5_000,
          raceName: entry.raceEntry.race.name,
          athlete: { name: entry.raceEntry.athlete.name, email: entry.raceEntry.athlete.email.toLowerCase() },
          bidderEmail: winner.bidder.email.toLowerCase(),
        });
      });
    });

    describe('when the auction has only a lost bid', () => {
      it('returns null', async () => {
        await prisma.bid.update({ where: { id: wonBidId }, data: { status: 'LOST' } });

        await expect(db.loadNotificationContext(auctionId)).resolves.toBeNull();
      });
    });
  });
});
