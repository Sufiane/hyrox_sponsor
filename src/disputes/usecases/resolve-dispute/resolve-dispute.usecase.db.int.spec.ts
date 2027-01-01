import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import {
  athleteId,
  bidderId,
  type AthleteId,
  type BidderId,
  type AuctionId,
  type BidId,
  type DisputeId,
} from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ResolveDisputeUsecaseDb } from './resolve-dispute.usecase.db';

const STRIKE_POLICY: BidderStrikeConfig = {
  tempBanThreshold: 3,
  permanentBanThreshold: 5,
  tempBanDays: 14,
  expiryDays: 180,
};

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);

type DisputedFixture = {
  bidderId: BidderId;
  auctionId: AuctionId;
  athleteId: AthleteId;
  athleteName: string;
  athleteEmail: string;
  zone: string;
  raceName: string;
  bidderEmail: string;
  disputeId: DisputeId;
  bidId: BidId;
  paymentIntentId: string;
};

describe.skipIf(!reachable)('ResolveDisputeUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let db: ResolveDisputeUsecaseDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    db = new ResolveDisputeUsecaseDb(database.prisma, STRIKE_POLICY);
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function disputedAuction(proofStatus?: 'PENDING' | 'APPROVED' | 'REJECTED'): Promise<DisputedFixture> {
    const auction = await createAuction(database.prisma, { outcome: 'DISPUTED', status: 'CLOSED' });
    const raceEntry = await database.prisma.raceEntry.findUniqueOrThrow({ where: { id: auction.raceEntryId } });
    const athlete = await database.prisma.athlete.findUniqueOrThrow({ where: { id: raceEntry.athleteId } });
    const bidder = await createBidder(database.prisma);
    const bid = await database.prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 15_000, status: 'WON' },
    });
    const paymentIntentId = `pi_disputed_${auction.id}`;

    await database.prisma.escrowTransaction.create({
      data: { bidId: bid.id, stripePaymentIntentId: paymentIntentId, type: 'CAPTURED', amountCents: 15_000 },
    });

    const dispute = await database.prisma.dispute.create({
      data: { auctionId: auction.id, raisedBy: bidder.id, reason: 'no sponsorship', status: 'OPEN' },
    });

    if (proofStatus !== undefined) {
      await database.prisma.sponsorshipProof.create({
        data: {
          auctionId: auction.id,
          mediaKey: `sponsorship-proofs/${auction.id}/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg`,
          mediaKind: 'PHOTO',
          contentType: 'image/jpeg',
          sizeBytes: 10,
          reviewStatus: proofStatus,
        },
      });
    }

    return {
      bidderId: bidderId(bidder.id),
      auctionId: auction.id as AuctionId,
      athleteId: athleteId(raceEntry.athleteId),
      athleteName: athlete.name,
      athleteEmail: athlete.email,
      zone: auction.zone,
      raceName: (await database.prisma.race.findUniqueOrThrow({ where: { id: raceEntry.raceId } })).name,
      bidderEmail: bidder.email.trim().toLowerCase(),
      disputeId: dispute.id as DisputeId,
      bidId: bid.id as BidId,
      paymentIntentId,
    };
  }

  function refundInput(fixture: DisputedFixture): Parameters<ResolveDisputeUsecaseDb['refund']>[0] {
    return {
      disputeId: fixture.disputeId,
      auctionId: fixture.auctionId,
      athleteId: fixture.athleteId,
      bidId: fixture.bidId,
      paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
      amountCents: cents(15_000),
      resolutionNotes: null,
      at: new Date(),
    };
  }

  describe('findResolveContext', () => {
    describe('when the auction is disputed with a captured won bid', () => {
      it('returns the branded context', async () => {
        const fixture = await disputedAuction('APPROVED');

        const found = await db.findResolveContext(fixture.disputeId);

        expect(found).toEqual({
          disputeId: fixture.disputeId,
          status: 'OPEN',
          auctionId: fixture.auctionId,
          athleteId: fixture.athleteId,
          raisedBy: fixture.bidderId,
          athleteName: fixture.athleteName,
          athleteEmail: fixture.athleteEmail,
          zone: fixture.zone,
          raceName: fixture.raceName,
          bidderEmail: fixture.bidderEmail,
          outcome: 'DISPUTED',
          transferId: null,
          wonBid: { bidId: fixture.bidId, amountCents: 15_000 },
          captured: { paymentIntentId: fixture.paymentIntentId, amountCents: 15_000 },
          hasRefunded: false,
          proofStatus: 'APPROVED',
        });
      });
    });
  });

  describe('refund', () => {
    describe('when the dispute is open and the auction disputed', () => {
      it('writes the dispute, the ledger row and the terminal flip atomically', async () => {
        const fixture = await disputedAuction();
        const at = new Date();

        const outcome = await db.refund({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          athleteId: fixture.athleteId,
          bidId: fixture.bidId,
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          amountCents: cents(15_000),
          resolutionNotes: 'refunded the bidder',
          at,
        });

        expect(outcome).toEqual({ resolved: true, ban: null });

        const dispute = await database.prisma.dispute.findUniqueOrThrow({ where: { id: fixture.disputeId } });
        const refunded = await database.prisma.escrowTransaction.findMany({
          where: { stripePaymentIntentId: fixture.paymentIntentId, type: 'REFUNDED' },
        });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });

        expect(dispute).toMatchObject({
          status: 'RESOLVED_REFUND',
          resolutionNotes: 'refunded the bidder',
          resolvedAt: at,
        });
        expect(refunded).toHaveLength(1);
        expect(refunded[0]).toMatchObject({ bidId: fixture.bidId, amountCents: 15_000 });
        expect(auction.outcome).toBe('REFUNDED');
        expect(auction.status).toBe('CLOSED');
      });

      it('writes one dispute_refunded strike and counts it on the athlete', async () => {
        const fixture = await disputedAuction();

        await db.refund(refundInput(fixture));

        const strikes = await database.prisma.strike.findMany({ where: { athleteId: fixture.athleteId } });
        const athlete = await database.prisma.athlete.findUniqueOrThrow({ where: { id: fixture.athleteId } });

        expect(strikes).toHaveLength(1);
        expect(strikes[0]).toMatchObject({ reason: 'dispute_refunded', triggeringAuctionId: fixture.auctionId });
        expect(athlete.strikeCount).toBe(1);
        expect(athlete.isBanned).toBe(false);
      });

      describe('when the athlete already has two active strikes', () => {
        it('bans the athlete and reports the new ban', async () => {
          const fixture = await disputedAuction();
          const earlier = await createAuction(database.prisma, { status: 'CLOSED' });
          const other = await createAuction(database.prisma, { status: 'CLOSED' });

          await database.prisma.strike.createMany({
            data: [
              { athleteId: fixture.athleteId, reason: 'proof_missed_deadline', triggeringAuctionId: earlier.id },
              { athleteId: fixture.athleteId, reason: 'proof_missed_deadline', triggeringAuctionId: other.id },
            ],
          });

          const outcome = await db.refund(refundInput(fixture));
          const athlete = await database.prisma.athlete.findUniqueOrThrow({ where: { id: fixture.athleteId } });

          expect(outcome).toEqual({ resolved: true, ban: { bannedAt: expect.any(Date), activeCount: 3 } });
          expect(athlete).toMatchObject({ isBanned: true, strikeCount: 3, banReason: 'strike_limit' });
        });
      });
    });

    describe('when the recorder fails inside the transaction', () => {
      it('rolls back the dispute, the ledger row, the auction flip and the strike', async () => {
        const fixture = await disputedAuction();

        await expect(db.refund({ ...refundInput(fixture), athleteId: athleteId('missing-athlete') })).rejects.toThrow(
          'athlete_not_found',
        );

        const dispute = await database.prisma.dispute.findUniqueOrThrow({ where: { id: fixture.disputeId } });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });
        const refunded = await database.prisma.escrowTransaction.findMany({
          where: { stripePaymentIntentId: fixture.paymentIntentId, type: 'REFUNDED' },
        });
        const strikes = await database.prisma.strike.findMany({ where: { triggeringAuctionId: fixture.auctionId } });

        expect(dispute.status).toBe('OPEN');
        expect(auction.outcome).toBe('DISPUTED');
        expect(refunded).toHaveLength(0);
        expect(strikes).toHaveLength(0);
      });
    });

    describe('when the dispute was already refunded', () => {
      it('returns not resolved and does not add a second strike', async () => {
        const fixture = await disputedAuction();

        await db.refund(refundInput(fixture));

        await expect(db.refund(refundInput(fixture))).resolves.toEqual({ resolved: false });

        const strikes = await database.prisma.strike.findMany({ where: { athleteId: fixture.athleteId } });
        const athlete = await database.prisma.athlete.findUniqueOrThrow({ where: { id: fixture.athleteId } });

        expect(strikes).toHaveLength(1);
        expect(athlete.strikeCount).toBe(1);
      });
    });

    describe('when the dispute is already resolved', () => {
      it('returns not resolved and writes nothing', async () => {
        const fixture = await disputedAuction();

        await database.prisma.dispute.update({
          where: { id: fixture.disputeId },
          data: { status: 'RESOLVED_UPHELD', resolvedAt: new Date() },
        });

        const outcome = await db.refund({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          athleteId: fixture.athleteId,
          bidId: fixture.bidId,
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          amountCents: cents(15_000),
          resolutionNotes: null,
          at: new Date(),
        });

        expect(outcome).toEqual({ resolved: false });

        const refunded = await database.prisma.escrowTransaction.findMany({
          where: { stripePaymentIntentId: fixture.paymentIntentId, type: 'REFUNDED' },
        });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });
        const dispute = await database.prisma.dispute.findUniqueOrThrow({ where: { id: fixture.disputeId } });
        const strikes = await database.prisma.strike.findMany({ where: { athleteId: fixture.athleteId } });

        expect(strikes).toHaveLength(0);
        expect(refunded).toHaveLength(0);
        expect(auction.outcome).toBe('DISPUTED');
        expect(dispute.status).toBe('RESOLVED_UPHELD');
      });
    });

    describe('when the refunded ledger row already exists', () => {
      it('keeps exactly one row', async () => {
        const fixture = await disputedAuction();

        await database.prisma.escrowTransaction.create({
          data: {
            bidId: fixture.bidId,
            stripePaymentIntentId: fixture.paymentIntentId,
            type: 'REFUNDED',
            amountCents: 15_000,
          },
        });

        const outcome = await db.refund({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          athleteId: fixture.athleteId,
          bidId: fixture.bidId,
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          amountCents: cents(15_000),
          resolutionNotes: null,
          at: new Date(),
        });

        expect(outcome).toEqual({ resolved: true, ban: null });

        const refunded = await database.prisma.escrowTransaction.findMany({
          where: { stripePaymentIntentId: fixture.paymentIntentId, type: 'REFUNDED' },
        });

        expect(refunded).toHaveLength(1);
      });
    });

    describe('when two refunds race on the same dispute', () => {
      it('lets exactly one win', async () => {
        const fixture = await disputedAuction();
        const input = {
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          athleteId: fixture.athleteId,
          bidId: fixture.bidId,
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          amountCents: cents(15_000),
          resolutionNotes: null,
          at: new Date(),
        };

        const results = await Promise.all([db.refund(input), db.refund(input)]);

        expect(results.filter((result) => result.resolved)).toHaveLength(1);

        const refunded = await database.prisma.escrowTransaction.findMany({
          where: { stripePaymentIntentId: fixture.paymentIntentId, type: 'REFUNDED' },
        });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });

        expect(refunded).toHaveLength(1);
        expect(auction.outcome).toBe('REFUNDED');
        expect(auction.status).toBe('CLOSED');
      });
    });
  });

  describe('uphold', () => {
    describe('when the proof is approved', () => {
      it('resolves the dispute and restores PROOF_APPROVED', async () => {
        const fixture = await disputedAuction('APPROVED');
        const at = new Date();

        const outcome = await db.uphold({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          bidderId: fixture.bidderId,
          outcome: 'PROOF_APPROVED',
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          resolutionNotes: 'proof checks out',
          at,
        });

        expect(outcome).toEqual({ resolved: true });

        const dispute = await database.prisma.dispute.findUniqueOrThrow({ where: { id: fixture.disputeId } });
        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });
        const refunded = await database.prisma.escrowTransaction.findMany({
          where: { stripePaymentIntentId: fixture.paymentIntentId, type: 'REFUNDED' },
        });

        expect(dispute).toMatchObject({
          status: 'RESOLVED_UPHELD',
          resolutionNotes: 'proof checks out',
          resolvedAt: at,
        });
        expect(auction.outcome).toBe('PROOF_APPROVED');
        expect(auction.status).toBe('CLOSED');
        expect(refunded).toHaveLength(0);

        const strikes = await database.prisma.strike.findMany({ where: { athleteId: fixture.athleteId } });
        const athlete = await database.prisma.athlete.findUniqueOrThrow({ where: { id: fixture.athleteId } });

        expect(strikes).toHaveLength(0);
        expect(athlete.strikeCount).toBe(0);

        const bidderStrikes = await database.prisma.bidderStrike.findMany({ where: { bidderId: fixture.bidderId } });

        expect(bidderStrikes).toHaveLength(1);
        expect(bidderStrikes[0]).toMatchObject({
          reason: 'dispute_lost',
          triggeringAuctionId: fixture.auctionId,
        });
      });
    });

    describe('when the proof is pending', () => {
      it('resolves the dispute and restores AWAITING_PROOF', async () => {
        const fixture = await disputedAuction('PENDING');

        const outcome = await db.uphold({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          bidderId: fixture.bidderId,
          outcome: 'AWAITING_PROOF',
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          resolutionNotes: null,
          at: new Date(),
        });

        expect(outcome).toEqual({ resolved: true });

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });

        expect(auction.outcome).toBe('AWAITING_PROOF');
        expect(auction.status).toBe('CLOSED');
      });
    });

    describe('when there is no proof', () => {
      it('resolves the dispute and restores AWAITING_PROOF', async () => {
        const fixture = await disputedAuction();

        const outcome = await db.uphold({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          bidderId: fixture.bidderId,
          outcome: 'AWAITING_PROOF',
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          resolutionNotes: null,
          at: new Date(),
        });

        expect(outcome).toEqual({ resolved: true });

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });

        expect(auction.outcome).toBe('AWAITING_PROOF');
        expect(auction.status).toBe('CLOSED');
      });
    });

    describe('when a refunded ledger row exists', () => {
      it('returns blocked and records no bidder strike', async () => {
        const fixture = await disputedAuction();

        await database.prisma.escrowTransaction.create({
          data: {
            bidId: fixture.bidId,
            stripePaymentIntentId: fixture.paymentIntentId,
            type: 'REFUNDED',
            amountCents: 15_000,
          },
        });

        const outcome = await db.uphold({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          bidderId: fixture.bidderId,
          outcome: 'AWAITING_PROOF',
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          resolutionNotes: null,
          at: new Date(),
        });

        expect(outcome).toEqual({ resolved: false, blocked: true });
        await expect(database.prisma.bidderStrike.count({ where: { bidderId: fixture.bidderId } })).resolves.toBe(0);
      });
    });

    describe('when the dispute is already resolved', () => {
      it('returns not resolved and leaves the auction disputed', async () => {
        const fixture = await disputedAuction();

        await database.prisma.dispute.update({
          where: { id: fixture.disputeId },
          data: { status: 'RESOLVED_REFUND', resolvedAt: new Date() },
        });

        const outcome = await db.uphold({
          disputeId: fixture.disputeId,
          auctionId: fixture.auctionId,
          bidderId: fixture.bidderId,
          outcome: 'AWAITING_PROOF',
          paymentIntentId: stripePaymentIntentId(fixture.paymentIntentId),
          resolutionNotes: null,
          at: new Date(),
        });

        expect(outcome).toEqual({ resolved: false });

        const auction = await database.prisma.auction.findUniqueOrThrow({ where: { id: fixture.auctionId } });

        expect(auction.outcome).toBe('DISPUTED');
      });
    });
  });
});
