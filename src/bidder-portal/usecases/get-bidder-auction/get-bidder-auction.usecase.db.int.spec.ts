import { auctionId, bidderId } from '../../../common/ids';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { GetBidderAuctionUsecaseDb } from './get-bidder-auction.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);

describe.skipIf(!reachable)('GetBidderAuctionUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let db: GetBidderAuctionUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    db = new GetBidderAuctionUsecaseDb(database.prisma);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('findBidderAuction', () => {
    describe('when the bidder participated', () => {
      it('returns own bids newest first, the standing amount, the proof and the latest dispute', async () => {
        const auction = await createAuction(database.prisma, { status: 'CLOSED', outcome: 'DISPUTED' });
        const alice = await createBidder(database.prisma);
        const bob = await createBidder(database.prisma);

        await database.prisma.bid.createMany({
          data: [
            {
              auctionId: auction.id,
              bidderId: alice.id,
              amountCents: 2_000,
              status: 'OUTBID',
              placedAt: new Date('2026-12-01T10:00:00Z'),
            },
            {
              auctionId: auction.id,
              bidderId: alice.id,
              amountCents: 4_000,
              status: 'WON',
              placedAt: new Date('2026-12-02T10:00:00Z'),
            },
            {
              auctionId: auction.id,
              bidderId: bob.id,
              amountCents: 3_000,
              status: 'OUTBID',
              placedAt: new Date('2026-12-01T12:00:00Z'),
            },
          ],
        });
        await database.prisma.sponsorshipProof.create({
          data: {
            auctionId: auction.id,
            mediaKey: 'proofs/key',
            mediaKind: 'VIDEO',
            contentType: 'video/mp4',
            sizeBytes: 100,
            reviewStatus: 'APPROVED',
          },
        });
        await database.prisma.dispute.create({
          data: { auctionId: auction.id, raisedBy: alice.id, reason: 'secret reason', status: 'OPEN' },
        });

        const record = await db.findBidderAuction(auctionId(auction.id), bidderId(alice.id));

        expect(record?.myBids.map((bid) => bid.amountCents)).toEqual([4_000, 2_000]);
        expect(record?.standingAmountCents).toBe(4_000);
        expect(record?.proof).toMatchObject({ reviewStatus: 'APPROVED', mediaKind: 'VIDEO' });
        expect(record?.latestDispute?.status).toBe('OPEN');
        expect(JSON.stringify(record)).not.toMatch(/secret reason|proofs\/key/);
      });
    });

    describe('when the bidder has not bid on the auction', () => {
      it('returns null', async () => {
        const auction = await createAuction(database.prisma);
        const alice = await createBidder(database.prisma);
        const bob = await createBidder(database.prisma);

        await database.prisma.bid.create({
          data: { auctionId: auction.id, bidderId: alice.id, amountCents: 2_000, status: 'LEADING' },
        });

        await expect(db.findBidderAuction(auctionId(auction.id), bidderId(bob.id))).resolves.toBeNull();
      });
    });

    describe('when the bidder only withdrew', () => {
      it('returns null', async () => {
        const auction = await createAuction(database.prisma);
        const carol = await createBidder(database.prisma);

        await database.prisma.bid.create({
          data: { auctionId: auction.id, bidderId: carol.id, amountCents: 2_000, status: 'WITHDRAWN' },
        });

        await expect(db.findBidderAuction(auctionId(auction.id), bidderId(carol.id))).resolves.toBeNull();
      });
    });

    describe('when the auction does not exist', () => {
      it('returns null', async () => {
        const dave = await createBidder(database.prisma);

        await expect(db.findBidderAuction(auctionId('missing'), bidderId(dave.id))).resolves.toBeNull();
      });
    });
  });
});
