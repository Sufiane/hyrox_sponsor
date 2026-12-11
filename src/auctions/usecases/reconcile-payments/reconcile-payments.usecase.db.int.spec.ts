import { auctionId, bidderId, bidId as toBidId } from '../../../common/ids';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createBidder, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ReconcilePaymentsUsecaseDb } from './reconcile-payments.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

describe.skipIf(!reachable)('ReconcilePaymentsUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: ReconcilePaymentsUsecaseDb;
  let ids: { auction: string; bidder: string; bid: string };

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new ReconcilePaymentsUsecaseDb(prisma);
  });

  beforeEach(async () => {
    const athlete = await createAthlete(prisma);
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const auction = await createAuction(prisma, { raceEntryId: entry.id });
    const bidder = await createBidder(prisma);
    const bid = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 5_000, status: 'OUTBID' },
    });
    ids = { auction: auction.id, bidder: bidder.id, bid: bid.id };
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the intent is a hold and the bid was charged on another intent', () => {
    beforeEach(async () => {
      await prisma.escrowTransaction.createMany({
        data: [
          { bidId: ids.bid, stripePaymentIntentId: `pi_hold_${ids.bid}`, type: 'AUTHORIZED', amountCents: 5_000 },
          { bidId: ids.bid, stripePaymentIntentId: `pi_charge_${ids.bid}`, type: 'CAPTURED', amountCents: 5_000 },
        ],
      });
    });

    it('returns the hold rows and the captured intent', async () => {
      await expect(db.findByIntent(stripePaymentIntentId(`pi_hold_${ids.bid}`))).resolves.toMatchObject({
        bidId: ids.bid,
        bidStatus: 'OUTBID',
        auctionOutcome: 'PENDING',
        types: ['AUTHORIZED'],
        authorizedCents: 5_000,
        capturedIntentId: `pi_charge_${ids.bid}`,
      });
    });
  });

  describe('when the intent has authorized, captured and refunded rows', () => {
    beforeEach(async () => {
      const intent = `pi_full_${ids.bid}`;

      await prisma.escrowTransaction.createMany({
        data: [
          { bidId: ids.bid, stripePaymentIntentId: intent, type: 'AUTHORIZED', amountCents: 5_000 },
          { bidId: ids.bid, stripePaymentIntentId: intent, type: 'CAPTURED', amountCents: 5_000 },
          { bidId: ids.bid, stripePaymentIntentId: intent, type: 'REFUNDED', amountCents: 5_000 },
        ],
      });
    });

    it('returns all three types', async () => {
      const ledger = await db.findByIntent(stripePaymentIntentId(`pi_full_${ids.bid}`));

      expect([...(ledger?.types ?? [])].sort()).toEqual(['AUTHORIZED', 'CAPTURED', 'REFUNDED']);
    });
  });

  describe('when no row carries the intent', () => {
    it('returns null', async () => {
      await expect(db.findByIntent(stripePaymentIntentId('pi_unknown'))).resolves.toBeNull();
    });

    it('still finds the bid by id', async () => {
      await expect(db.findBid(toBidId(ids.bid))).resolves.toMatchObject({ capturedIntentId: null });
    });
  });

  describe('when the bid does not exist', () => {
    it('finds nothing', async () => {
      await expect(db.findBid(toBidId('missing'))).resolves.toBeNull();
    });
  });

  describe('when the auction and bidder exist', () => {
    it('recognises the origin', async () => {
      await expect(db.originExists(auctionId(ids.auction), bidderId(ids.bidder))).resolves.toBe(true);
    });
  });

  describe('when the auction is unknown', () => {
    it('does not recognise the origin', async () => {
      await expect(db.originExists(auctionId('missing'), bidderId(ids.bidder))).resolves.toBe(false);
    });
  });

  describe('when the bidder is unknown', () => {
    it('does not recognise the origin', async () => {
      await expect(db.originExists(auctionId(ids.auction), bidderId('missing'))).resolves.toBe(false);
    });
  });
});
