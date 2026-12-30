import { bidderId } from '../common/ids';
import { createAuction, createBidder } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { BidderPortalDb } from './bidder-portal.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);

describe.skipIf(!reachable)('BidderPortalDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let db: BidderPortalDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    db = new BidderPortalDb(database.prisma);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('listBidderAuctionRows', () => {
    describe('when two bidders bid on the same auction', () => {
      it('returns only the caller own bids plus the standing amount', async () => {
        const auction = await createAuction(database.prisma, { status: 'CLOSED', outcome: 'AWAITING_PROOF' });
        const alice = await createBidder(database.prisma);
        const bob = await createBidder(database.prisma);

        await database.prisma.bid.create({
          data: { auctionId: auction.id, bidderId: alice.id, amountCents: 2_000, status: 'OUTBID' },
        });
        await database.prisma.bid.create({
          data: { auctionId: auction.id, bidderId: bob.id, amountCents: 3_000, status: 'WON' },
        });

        const aliceRows = await db.listBidderAuctionRows(bidderId(alice.id), 101);
        const bobRows = await db.listBidderAuctionRows(bidderId(bob.id), 101);

        expect(aliceRows).toHaveLength(1);
        expect(aliceRows[0].myBids.map((bid) => bid.amountCents)).toEqual([2_000]);
        expect(aliceRows[0].standingAmountCents).toBe(3_000);
        expect(bobRows[0].myBids.map((bid) => bid.amountCents)).toEqual([3_000]);
      });
    });

    describe('when the bidder only has a withdrawn bid on an auction', () => {
      it('omits that auction and hides withdrawn bids elsewhere', async () => {
        const hidden = await createAuction(database.prisma);
        const shown = await createAuction(database.prisma);
        const carol = await createBidder(database.prisma);

        await database.prisma.bid.create({
          data: { auctionId: hidden.id, bidderId: carol.id, amountCents: 2_000, status: 'WITHDRAWN' },
        });
        await database.prisma.bid.createMany({
          data: [
            { auctionId: shown.id, bidderId: carol.id, amountCents: 2_000, status: 'WITHDRAWN' },
            { auctionId: shown.id, bidderId: carol.id, amountCents: 2_500, status: 'LEADING' },
          ],
        });

        const rows = await db.listBidderAuctionRows(bidderId(carol.id), 101);

        expect(rows.map((row) => row.auctionId)).toEqual([shown.id]);
        expect(rows[0].myBids.map((bid) => bid.status)).toEqual(['LEADING']);
      });
    });

    describe('when the bidder has bids on several auctions', () => {
      it('orders by closeAt descending and honours the limit', async () => {
        const dave = await createBidder(database.prisma);
        const ids: string[] = [];

        for (const offset of [1, 3, 2]) {
          const auction = await createAuction(database.prisma, {
            closeAt: new Date(Date.now() + offset * 3_600_000),
          });

          ids.push(auction.id);
          await database.prisma.bid.create({
            data: { auctionId: auction.id, bidderId: dave.id, amountCents: 2_000, status: 'LEADING' },
          });
        }

        const all = await db.listBidderAuctionRows(bidderId(dave.id), 101);
        const capped = await db.listBidderAuctionRows(bidderId(dave.id), 2);

        expect(all.map((row) => row.auctionId)).toEqual([ids[1], ids[2], ids[0]]);
        expect(capped.map((row) => row.auctionId)).toEqual([ids[1], ids[2]]);
      });
    });

    describe('when the athlete forfeited by missing the proof deadline', () => {
      it('returns the forfeited outcome with no proof or dispute', async () => {
        const auction = await createAuction(database.prisma, { status: 'CLOSED', outcome: 'FORFEITED_FEE' });
        const frank = await createBidder(database.prisma);

        await database.prisma.bid.create({
          data: { auctionId: auction.id, bidderId: frank.id, amountCents: 5_000, status: 'WON' },
        });

        const [row] = await db.listBidderAuctionRows(bidderId(frank.id), 101);

        expect(row.outcome).toBe('FORFEITED_FEE');
        expect(row.proofReviewStatus).toBeNull();
        expect(row.latestDisputeStatus).toBeNull();
      });
    });

    describe('when the auction has a proof and several disputes', () => {
      it('returns the proof review status and the latest dispute status', async () => {
        const auction = await createAuction(database.prisma, { status: 'CLOSED', outcome: 'DISPUTED' });
        const erin = await createBidder(database.prisma);

        await database.prisma.bid.create({
          data: { auctionId: auction.id, bidderId: erin.id, amountCents: 4_000, status: 'WON' },
        });
        await database.prisma.sponsorshipProof.create({
          data: {
            auctionId: auction.id,
            mediaKey: 'proofs/key',
            mediaKind: 'PHOTO',
            contentType: 'image/jpeg',
            sizeBytes: 100,
            reviewStatus: 'APPROVED',
          },
        });
        await database.prisma.dispute.create({
          data: {
            auctionId: auction.id,
            raisedBy: erin.id,
            reason: 'first',
            status: 'RESOLVED_UPHELD',
            createdAt: new Date('2026-12-01T10:00:00Z'),
          },
        });
        await database.prisma.dispute.create({
          data: {
            auctionId: auction.id,
            raisedBy: erin.id,
            reason: 'second',
            status: 'OPEN',
            createdAt: new Date('2026-12-05T10:00:00Z'),
          },
        });

        const [row] = await db.listBidderAuctionRows(bidderId(erin.id), 101);

        expect(row.proofReviewStatus).toBe('APPROVED');
        expect(row.latestDisputeStatus).toBe('OPEN');
      });
    });
  });

  describe('findBidderAuth', () => {
    it('returns the stored token version and null for an unknown id', async () => {
      const frank = await createBidder(database.prisma);

      await expect(db.findBidderAuth(bidderId(frank.id))).resolves.toEqual({
        id: frank.id,
        tokenVersion: frank.tokenVersion,
      });
      await expect(db.findBidderAuth(bidderId('missing'))).resolves.toBeNull();
    });
  });
});
