import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import type { AuctionId, BidderId, BidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId, stripePaymentMethodId } from '../../../common/stripe-ids';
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

const STRIKE_POLICY: BidderStrikeConfig = {
  tempBanThreshold: 3,
  permanentBanThreshold: 5,
  tempBanDays: 14,
  expiryDays: 180,
};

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
    db = new SettleAuctionsUsecaseDb(prisma, STRIKE_POLICY);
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

  describe('when releasing a claimed lease', () => {
    beforeEach(async () => {
      const now = new Date();
      await db.claim(auctionId, now, new Date(now.getTime() - FIVE_MINUTES_MILLIS));
    });

    it('makes the auction pending again', async () => {
      const staleBefore = new Date(Date.now() - FIVE_MINUTES_MILLIS);

      await expect(db.findPending(staleBefore, null, 100)).resolves.not.toContain(auctionId);

      await db.releaseLease(auctionId);

      await expect(db.findPending(staleBefore, null, 100)).resolves.toContain(auctionId);
    });

    describe('when the auction already moved on', () => {
      beforeEach(async () => {
        await prisma.auction.update({
          where: { id: auctionId },
          data: { outcome: 'AWAITING_PROOF', settlementClaimedAt: new Date() },
        });
      });

      it('leaves it untouched', async () => {
        await db.releaseLease(auctionId);

        await expect(db.findLeaseState(auctionId)).resolves.toMatchObject({
          outcome: 'AWAITING_PROOF',
          settlementClaimedAt: expect.any(Date),
        });
      });
    });
  });

  describe('when reading the lease state', () => {
    it('returns null for an unknown auction', async () => {
      await expect(db.findLeaseState('missing' as AuctionId)).resolves.toBeNull();
    });

    it('reports status, outcome and a free lease', async () => {
      await expect(db.findLeaseState(auctionId)).resolves.toEqual({
        status: 'CLOSED',
        outcome: 'PAYMENT_PENDING',
        settlementClaimedAt: null,
      });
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

  describe('when pinning the close-charge card', () => {
    it('starts unpinned', async () => {
      await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({ pinnedCard: null });
    });

    it('persists the pin and reads it back as the pinned card', async () => {
      await db.pinCloseChargeCard(wonBidId, stripePaymentMethodId('pm_1'));

      await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({
        pinnedCard: { paymentMethodId: 'pm_1' },
      });

      const bid = await prisma.bid.findUniqueOrThrow({ where: { id: wonBidId } });

      expect(bid.closeChargePaymentMethodId).toBe('pm_1');
    });

    it('does not overwrite an existing pin', async () => {
      await db.pinCloseChargeCard(wonBidId, stripePaymentMethodId('pm_first'));
      await db.pinCloseChargeCard(wonBidId, stripePaymentMethodId('pm_second'));

      await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({
        pinnedCard: { paymentMethodId: 'pm_first' },
      });
    });

    it('settles concurrent pins on a single value', async () => {
      const first = stripePaymentMethodId('pm_first');
      const second = stripePaymentMethodId('pm_second');

      const [firstResult, secondResult] = await Promise.all([
        db.pinCloseChargeCard(wonBidId, first),
        db.pinCloseChargeCard(wonBidId, second),
      ]);

      expect(firstResult).toBe(secondResult);
      await expect(db.loadSettlement(auctionId)).resolves.toMatchObject({
        pinnedCard: { paymentMethodId: firstResult },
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

  describe('when marked failed with a strike charged', () => {
    it('records the strike for the failed bidder', async () => {
      const winningBid = await prisma.bid.findUniqueOrThrow({ where: { id: wonBidId } });
      const strikeBidder = winningBid.bidderId as BidderId;

      await db.markPaymentFailed({
        auctionId,
        failedBidId: wonBidId,
        failedCharge: null,
        strike: { bidderId: strikeBidder, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED },
      });

      const strikes = await prisma.bidderStrike.findMany({ where: { triggeringAuctionId: auctionId } });

      expect(strikes).toHaveLength(1);
      expect(strikes[0]).toMatchObject({ bidderId: strikeBidder, reason: 'payment_failed' });
    });

    describe('and the bid flip compare-and-set misses', () => {
      it('leaves no strike behind', async () => {
        const winningBid = await prisma.bid.findUniqueOrThrow({ where: { id: wonBidId } });
        await prisma.bid.update({ where: { id: wonBidId }, data: { status: 'LOST' } });

        await expect(
          db.markPaymentFailed({
            auctionId,
            failedBidId: wonBidId,
            failedCharge: null,
            strike: { bidderId: winningBid.bidderId as BidderId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED },
          }),
        ).resolves.toBe(false);

        await expect(prisma.bidderStrike.count({ where: { triggeringAuctionId: auctionId } })).resolves.toBe(0);
        await expect(prisma.auction.findUniqueOrThrow({ where: { id: auctionId } })).resolves.toMatchObject({
          outcome: 'PAYMENT_PENDING',
        });
      });
    });
  });

  describe('when marked failed with a declined intent', () => {
    it('records FAILED and the outcome', async () => {
      await db.markPaymentFailed({
        auctionId,
        failedBidId: wonBidId,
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

  describe('when waiting for the bidder to authenticate', () => {
    const deadlineAt = new Date('2026-11-10T06:00:00Z');
    let waiting: { auctionId: AuctionId; paymentIntentId: ReturnType<typeof stripePaymentIntentId>; deadlineAt: Date };

    beforeEach(async () => {
      waiting = { auctionId, paymentIntentId: stripePaymentIntentId(`pi_won_${auctionId}`), deadlineAt };
      await prisma.auction.update({ where: { id: auctionId }, data: { settlementClaimedAt: new Date() } });
    });

    describe('when marked twice', () => {
      it('reports the second write as stale', async () => {
        await expect(db.markActionRequired(waiting)).resolves.toBe(true);
        await expect(db.markActionRequired(waiting)).resolves.toBe(false);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction).toMatchObject({
          outcome: 'PAYMENT_ACTION_REQUIRED',
          paymentActionDeadlineAt: deadlineAt,
          paymentActionIntentId: `pi_won_${auctionId}`,
          settlementClaimedAt: null,
        });
      });
    });

    describe('when marked paid afterwards', () => {
      it('captures once and clears the action columns', async () => {
        await db.markActionRequired(waiting);

        await expect(
          db.markPaid({
            auctionId,
            bidId: wonBidId,
            paymentIntentId: waiting.paymentIntentId,
            amountCents: cents(5_000),
            proofDeadlineAt: new Date('2026-11-16T15:00:00Z'),
          }),
        ).resolves.toBe(true);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
        const captured = await prisma.escrowTransaction.count({ where: { bidId: wonBidId, type: 'CAPTURED' } });

        expect(auction).toMatchObject({
          outcome: 'AWAITING_PROOF',
          paymentActionDeadlineAt: null,
          paymentActionIntentId: null,
        });
        expect(captured).toBe(1);
      });
    });

    describe('when marked failed afterwards', () => {
      it('writes FAILED and flips the bid', async () => {
        await db.markActionRequired(waiting);

        await expect(db.markPaymentFailed({ auctionId, failedBidId: wonBidId, failedCharge: null })).resolves.toBe(
          true,
        );

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
        const bid = await prisma.bid.findUniqueOrThrow({ where: { id: wonBidId } });

        expect(auction).toMatchObject({
          outcome: 'PAYMENT_FAILED',
          paymentActionDeadlineAt: null,
          paymentActionIntentId: null,
        });
        expect(bid.status).toBe('PAYMENT_FAILED');
      });
    });

    describe('when handed over afterwards', () => {
      beforeEach(async () => {
        await db.markActionRequired(waiting);
      });

      it('returns the auction to PAYMENT_PENDING and clears the action columns', async () => {
        await expect(
          db.handOver({ auctionId, failedBidId: wonBidId, failedCharge: null, nextBidId: lostBidId }),
        ).resolves.toBe('handed_over');

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction).toMatchObject({
          outcome: 'PAYMENT_PENDING',
          paymentActionDeadlineAt: null,
          paymentActionIntentId: null,
        });
      });

      it('keeps a single WON bid', async () => {
        await db.handOver({ auctionId, failedBidId: wonBidId, failedCharge: null, nextBidId: lostBidId });

        await expect(prisma.bid.count({ where: { auctionId, status: 'WON' } })).resolves.toBe(1);
      });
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

  describe('fallback', () => {
    type BidSeed = {
      amount: number;
      status?: 'WON' | 'LOST' | 'PAYMENT_FAILED';
      consent?: string | null;
      card?: boolean;
      bidder?: string;
      placedAt?: Date;
    };

    let fallbackAuctionId: AuctionId;
    const bidders = new Map<string, string>();

    async function bidderFor(name: string, card: boolean): Promise<string> {
      const known = bidders.get(name);

      if (known !== undefined) {
        return known;
      }

      const bidder = await createBidder(
        prisma,
        card
          ? {
              stripeCustomerId: `cus_${name}_${fallbackAuctionId}`,
              defaultPaymentMethodId: 'pm_1',
              cardBrand: 'visa',
              cardLast4: '4242',
            }
          : {},
      );
      bidders.set(name, bidder.id);

      return bidder.id;
    }

    async function seed(name: string, bid: BidSeed): Promise<BidId> {
      const created = await prisma.bid.create({
        data: {
          auctionId: fallbackAuctionId,
          bidderId: await bidderFor(bid.bidder ?? name, bid.card ?? true),
          amountCents: bid.amount,
          status: bid.status ?? 'LOST',
          fallbackConsentVersion: bid.consent === undefined ? '2026-12-03' : bid.consent,
          ...(bid.placedAt === undefined ? {} : { placedAt: bid.placedAt }),
        },
      });

      return created.id as BidId;
    }

    let failingBidderId: BidderId;

    beforeEach(async () => {
      failingBidderId = 'no-such-bidder' as BidderId;
      bidders.clear();
      const auction = await createAuction(prisma, { status: 'CLOSED', outcome: 'PAYMENT_PENDING' });
      fallbackAuctionId = auction.id as AuctionId;
    });

    describe('when picking a candidate', () => {
      describe('when several consented bids were lost', () => {
        it('picks the highest', async () => {
          await seed('low', { amount: 3_000 });
          const high = await seed('high', { amount: 4_000 });
          await seed('winner', { amount: 5_000, status: 'WON' });

          const lookup = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);

          expect(lookup.candidate).toMatchObject({ bidId: high, amountCents: 4_000 });
          expect(lookup.failedAttempts).toBe(0);
        });
      });

      describe('when the highest lost bid has no consent', () => {
        it('skips it', async () => {
          await seed('unconsented', { amount: 4_000, consent: null });
          const consented = await seed('consented', { amount: 3_000 });

          const lookup = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);

          expect(lookup.candidate?.bidId).toBe(consented);
        });
      });

      describe('when the highest lost bidder has no saved card', () => {
        it('skips it', async () => {
          await seed('nocard', { amount: 4_000, card: false });
          const carded = await seed('carded', { amount: 3_000 });

          const lookup = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);

          expect(lookup.candidate?.bidId).toBe(carded);
        });
      });

      describe('when the failed bidder also holds another lost bid', () => {
        it('skips that bid', async () => {
          await seed('first', { amount: 6_000, status: 'PAYMENT_FAILED' });
          await seed('winner', { amount: 5_000, status: 'WON', bidder: 'first' });
          await seed('first-earlier', { amount: 4_500, bidder: 'first' });
          const other = await seed('other', { amount: 4_000 });

          const lookup = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);

          expect(lookup.candidate?.bidId).toBe(other);
          expect(lookup.failedAttempts).toBe(1);
        });
      });

      describe('when the failing bid is still WON and its bidder holds a consented lost bid', () => {
        it('finds no candidate', async () => {
          await seed('winner', { amount: 5_000, status: 'WON' });
          await seed('winner-earlier', { amount: 4_500, bidder: 'winner' });
          await seed('ineligible', { amount: 4_000, consent: null });
          failingBidderId = (
            await prisma.bid.findFirstOrThrow({ where: { auctionId: fallbackAuctionId, status: 'WON' } })
          ).bidderId as BidderId;

          const lookup = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);

          expect(lookup.candidate).toBeNull();
        });
      });

      describe('when the bidder latest bid carries no consent', () => {
        it('is not eligible even with an earlier consented bid', async () => {
          await seed('winner', { amount: 5_000, status: 'WON' });
          await seed('earlier', { amount: 10_000, bidder: 'raiser', placedAt: new Date('2026-11-01T09:00:00Z') });
          await seed('later', {
            amount: 15_000,
            bidder: 'raiser',
            consent: null,
            placedAt: new Date('2026-11-01T10:00:00Z'),
          });

          const lookup = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);

          expect(lookup.candidate).toBeNull();
        });
      });

      describe('when two eligible bids have equal amounts', () => {
        it('picks the earlier placed one', async () => {
          await seed('late', { amount: 4_000, placedAt: new Date('2026-11-01T10:00:00Z') });
          const early = await seed('early', { amount: 4_000, placedAt: new Date('2026-11-01T09:00:00Z') });

          const lookup = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);

          expect(lookup.candidate?.bidId).toBe(early);
        });
      });

      describe('when nobody is eligible', () => {
        it('returns no candidate and counts failed attempts', async () => {
          await seed('unconsented', { amount: 4_000, consent: null });
          await seed('failed-one', { amount: 5_000, status: 'PAYMENT_FAILED' });
          await seed('failed-two', { amount: 6_000, status: 'PAYMENT_FAILED' });

          await expect(db.findFallbackCandidate(fallbackAuctionId, failingBidderId)).resolves.toEqual({
            candidate: null,
            failedAttempts: 2,
          });
        });
      });

      describe('when a candidate exists', () => {
        it('brands its ids and amount', async () => {
          const bidId = await seed('runner-up', { amount: 4_000 });
          const found = await db.findFallbackCandidate(fallbackAuctionId, failingBidderId);
          const bid = await prisma.bid.findUniqueOrThrow({ where: { id: bidId } });

          expect(found.candidate).toEqual({
            bidId,
            bidderId: bid.bidderId as BidderId,
            amountCents: 4_000,
          });
        });
      });
    });

    describe('when handing over', () => {
      let failedBidId: BidId;
      let nextBidId: BidId;

      beforeEach(async () => {
        failedBidId = await seed('winner', { amount: 5_000, status: 'WON' });
        nextBidId = await seed('runner-up', { amount: 4_000 });
        await prisma.auction.update({
          where: { id: fallbackAuctionId },
          data: { settlementClaimedAt: new Date(), settlementAttempts: 2 },
        });
      });

      describe('when both bids and the auction are in the expected state', () => {
        it('swaps the statuses and keeps the auction pending without a lease', async () => {
          await expect(
            db.handOver({ auctionId: fallbackAuctionId, failedBidId, failedCharge: null, nextBidId }),
          ).resolves.toBe('handed_over');

          const failed = await prisma.bid.findUniqueOrThrow({ where: { id: failedBidId } });
          const next = await prisma.bid.findUniqueOrThrow({ where: { id: nextBidId } });
          const auction = await prisma.auction.findUniqueOrThrow({ where: { id: fallbackAuctionId } });

          expect(failed.status).toBe('PAYMENT_FAILED');
          expect(next.status).toBe('WON');
          expect(auction).toMatchObject({
            outcome: 'PAYMENT_PENDING',
            settlementAttempts: 0,
            settlementClaimedAt: null,
          });
        });

        it('writes the FAILED escrow row once', async () => {
          const failedCharge = {
            bidId: failedBidId,
            paymentIntentId: stripePaymentIntentId(`pi_failed_${fallbackAuctionId}`),
            amountCents: cents(5_000),
          };

          await db.handOver({ auctionId: fallbackAuctionId, failedBidId, failedCharge, nextBidId });

          const failed = await prisma.escrowTransaction.count({ where: { bidId: failedBidId, type: 'FAILED' } });

          expect(failed).toBe(1);
        });
      });

      describe('when the auction is no longer PAYMENT_PENDING', () => {
        beforeEach(async () => {
          await prisma.auction.update({ where: { id: fallbackAuctionId }, data: { outcome: 'AWAITING_PROOF' } });
        });

        it('returns conflict and changes nothing', async () => {
          const failedCharge = {
            bidId: failedBidId,
            paymentIntentId: stripePaymentIntentId(`pi_failed_${fallbackAuctionId}`),
            amountCents: cents(5_000),
          };

          await expect(
            db.handOver({ auctionId: fallbackAuctionId, failedBidId, failedCharge, nextBidId }),
          ).resolves.toBe('conflict');

          const failed = await prisma.bid.findUniqueOrThrow({ where: { id: failedBidId } });
          const next = await prisma.bid.findUniqueOrThrow({ where: { id: nextBidId } });
          const escrowRows = await prisma.escrowTransaction.count({ where: { bidId: failedBidId, type: 'FAILED' } });

          expect([failed.status, next.status, escrowRows]).toEqual(['WON', 'LOST', 0]);
        });
      });

      describe('when the failed bid is not WON', () => {
        beforeEach(async () => {
          await prisma.bid.update({ where: { id: failedBidId }, data: { status: 'PAYMENT_FAILED' } });
        });

        it('returns conflict and leaves the candidate LOST', async () => {
          await expect(
            db.handOver({ auctionId: fallbackAuctionId, failedBidId, failedCharge: null, nextBidId }),
          ).resolves.toBe('conflict');

          const next = await prisma.bid.findUniqueOrThrow({ where: { id: nextBidId } });

          expect(next.status).toBe('LOST');
        });
      });

      describe('when the candidate is not LOST', () => {
        beforeEach(async () => {
          await prisma.bid.update({ where: { id: nextBidId }, data: { status: 'WITHDRAWN' } });
        });

        it('returns candidate_unavailable and leaves the failed bid WON', async () => {
          await expect(
            db.handOver({ auctionId: fallbackAuctionId, failedBidId, failedCharge: null, nextBidId }),
          ).resolves.toBe('candidate_unavailable');

          const failed = await prisma.bid.findUniqueOrThrow({ where: { id: failedBidId } });

          expect(failed.status).toBe('WON');
        });
      });
    });

    describe('when failing terminally', () => {
      it('flips the failed bid and the auction to PAYMENT_FAILED', async () => {
        const failedBidId = await seed('winner', { amount: 5_000, status: 'WON' });

        await expect(
          db.markPaymentFailed({ auctionId: fallbackAuctionId, failedBidId, failedCharge: null }),
        ).resolves.toBe(true);

        const failed = await prisma.bid.findUniqueOrThrow({ where: { id: failedBidId } });
        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: fallbackAuctionId } });

        expect(failed.status).toBe('PAYMENT_FAILED');
        expect(auction.outcome).toBe('PAYMENT_FAILED');
      });

      describe('when the failed bid is no longer WON', () => {
        it('returns false and leaves the auction pending', async () => {
          const failedBidId = await seed('winner', { amount: 5_000, status: 'LOST' });

          await expect(
            db.markPaymentFailed({ auctionId: fallbackAuctionId, failedBidId, failedCharge: null }),
          ).resolves.toBe(false);

          const auction = await prisma.auction.findUniqueOrThrow({ where: { id: fallbackAuctionId } });

          expect(auction.outcome).toBe('PAYMENT_PENDING');
        });
      });
    });
  });

  describe('loadNotificationContext', () => {
    describe('when the bid belongs to the auction', () => {
      it('returns recipients, amount and race details', async () => {
        const context = await db.loadNotificationContext(auctionId, wonBidId);
        const entry = await prisma.auction.findUniqueOrThrow({
          where: { id: auctionId },
          include: { raceEntry: { include: { race: true, athlete: true } } },
        });
        const winner = await prisma.bid.findUniqueOrThrow({ where: { id: wonBidId }, include: { bidder: true } });

        expect(context).toMatchObject({
          auctionId,
          bidId: wonBidId,
          amountCents: 5_000,
          raceName: entry.raceEntry.race.name,
          athlete: { name: entry.raceEntry.athlete.name, email: entry.raceEntry.athlete.email.toLowerCase() },
          bidderEmail: winner.bidder.email.toLowerCase(),
        });
      });
    });

    describe.each([
      { label: 'has no Connect account', hasAccount: false, details: false, payouts: false, status: 'NOT_STARTED' },
      { label: 'has not submitted details', hasAccount: true, details: false, payouts: false, status: 'INCOMPLETE' },
      { label: 'has payouts disabled', hasAccount: true, details: true, payouts: false, status: 'RESTRICTED' },
      { label: 'is fully set up', hasAccount: true, details: true, payouts: true, status: 'READY' },
    ])('when the athlete $label', ({ hasAccount, details, payouts, status }) => {
      beforeEach(async () => {
        const auction = await prisma.auction.findUniqueOrThrow({
          where: { id: auctionId },
          include: { raceEntry: true },
        });

        await prisma.athlete.update({
          where: { id: auction.raceEntry.athleteId },
          data: {
            stripeConnectAccountId: hasAccount ? `acct_${auctionId}` : null,
            stripeConnectDetailsSubmitted: details,
            stripeConnectPayoutsEnabled: payouts,
          },
        });
      });

      it('returns the athlete id and payout status', async () => {
        const auction = await prisma.auction.findUniqueOrThrow({
          where: { id: auctionId },
          include: { raceEntry: true },
        });

        await expect(db.loadNotificationContext(auctionId, wonBidId)).resolves.toMatchObject({
          athleteId: auction.raceEntry.athleteId,
          payoutStatus: status,
        });
      });
    });

    describe('when the auction is waiting for payment action', () => {
      it('returns the stored action deadline and no link', async () => {
        const deadline = new Date('2026-11-15T10:00:00.000Z');

        await prisma.auction.update({ where: { id: auctionId }, data: { paymentActionDeadlineAt: deadline } });

        await expect(db.loadNotificationContext(auctionId, wonBidId)).resolves.toMatchObject({
          actionDeadlineAt: deadline,
          recoveryLink: null,
        });
      });
    });

    describe('when the bid is no longer WON', () => {
      it('still returns its context', async () => {
        await prisma.bid.update({ where: { id: wonBidId }, data: { status: 'PAYMENT_FAILED' } });

        await expect(db.loadNotificationContext(auctionId, wonBidId)).resolves.toMatchObject({
          bidId: wonBidId,
          amountCents: 5_000,
        });
      });
    });

    describe('when the bid belongs to another auction', () => {
      it('returns null', async () => {
        const other = await createAuction(prisma, { status: 'CLOSED', outcome: 'PAYMENT_PENDING' });

        await expect(db.loadNotificationContext(other.id as AuctionId, wonBidId)).resolves.toBeNull();
      });
    });
  });
});
