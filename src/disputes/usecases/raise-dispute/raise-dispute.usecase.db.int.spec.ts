import type { AuctionId, BidderId } from '../../../common/ids';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { RaiseDisputeUsecaseDb } from './raise-dispute.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);

describe.skipIf(!reachable)('RaiseDisputeUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let db: RaiseDisputeUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    db = new RaiseDisputeUsecaseDb(database.prisma);
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function capturedAuction(outcome: 'AWAITING_PROOF' | 'PROOF_APPROVED'): Promise<{
    auctionId: AuctionId;
    bidderId: BidderId;
    paymentIntentId: string;
  }> {
    const auction = await createAuction(database.prisma, { outcome, status: 'CLOSED' });
    const bidder = await createBidder(database.prisma);
    const bid = await database.prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 15_000, status: 'WON' },
    });
    const paymentIntentId = `pi_captured_${auction.id}`;

    await database.prisma.escrowTransaction.create({
      data: { bidId: bid.id, stripePaymentIntentId: paymentIntentId, type: 'CAPTURED', amountCents: 15_000 },
    });

    return { auctionId: auction.id as AuctionId, bidderId: bidder.id as BidderId, paymentIntentId };
  }

  describe('raise', () => {
    describe('when the auction awaits proof', () => {
      it('flips it to DISPUTED and creates the open dispute', async () => {
        const { auctionId, bidderId } = await capturedAuction('AWAITING_PROOF');

        const outcome = await db.raise({ auctionId, bidderId, reason: 'no sponsorship' });

        expect(outcome.created).toBe(true);

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
        const disputes = await database.prisma.dispute.findMany({ where: { auctionId } });

        expect(auction.outcome).toBe('DISPUTED');
        expect(auction.status).toBe('CLOSED');
        expect(disputes).toHaveLength(1);
        expect(disputes[0]).toMatchObject({ raisedBy: bidderId, reason: 'no sponsorship', status: 'OPEN' });
        expect(outcome.created && outcome.disputeId).toBe(disputes[0].id);
      });
    });

    describe('when the auction is proof approved', () => {
      it('flips it to DISPUTED and creates the open dispute', async () => {
        const { auctionId, bidderId } = await capturedAuction('PROOF_APPROVED');

        await expect(db.raise({ auctionId, bidderId, reason: 'not my zone' })).resolves.toMatchObject({
          created: true,
        });

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('DISPUTED');
      });
    });

    describe('when the auction is already disputed', () => {
      it('returns not created and keeps exactly one dispute', async () => {
        const { auctionId, bidderId } = await capturedAuction('AWAITING_PROOF');

        await db.raise({ auctionId, bidderId, reason: 'first' });
        const second = await db.raise({ auctionId, bidderId, reason: 'second' });

        expect(second).toEqual({ created: false });

        const disputes = await database.prisma.dispute.findMany({ where: { auctionId } });

        expect(disputes).toHaveLength(1);
        expect(disputes[0].reason).toBe('first');
      });
    });

    describe('when two raises race on the same auction', () => {
      it('lets exactly one create a dispute', async () => {
        const { auctionId, bidderId } = await capturedAuction('AWAITING_PROOF');
        const input = { auctionId, bidderId, reason: 'race' };

        const results = await Promise.all([db.raise(input), db.raise(input)]);

        expect(results.filter((result) => result.created)).toHaveLength(1);

        const disputes = await database.prisma.dispute.findMany({ where: { auctionId } });

        expect(disputes).toHaveLength(1);
      });
    });

    describe('when the auction outcome is not eligible', () => {
      it('returns not created and leaves the outcome untouched', async () => {
        const { auctionId, bidderId } = await capturedAuction('AWAITING_PROOF');

        await database.prisma.auction.update({ where: { id: auctionId }, data: { outcome: 'COMPLETED' } });
        const outcome = await db.raise({ auctionId, bidderId, reason: 'too late' });

        expect(outcome).toEqual({ created: false });

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
        const disputes = await database.prisma.dispute.findMany({ where: { auctionId } });

        expect(auction.outcome).toBe('COMPLETED');
        expect(disputes).toHaveLength(0);
      });
    });
  });

  describe('findRaiseContext', () => {
    describe('when the auction has a captured won bid', () => {
      it('returns the branded context', async () => {
        const { auctionId, bidderId, paymentIntentId } = await capturedAuction('AWAITING_PROOF');

        const found = await db.findRaiseContext(auctionId);

        expect(found).toEqual({
          outcome: 'AWAITING_PROOF',
          wonBid: { bidId: expect.any(String), bidderId, amountCents: 15_000 },
          captured: { paymentIntentId, amountCents: 15_000 },
          openDispute: null,
        });
      });
    });
  });
});
