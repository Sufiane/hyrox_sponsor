import { ConfigService } from '@nestjs/config';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { StripeGateway } from '../../../stripe/stripe-gateway';
import { createAthlete, createAuction, createBidder, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { ExpireNotifier } from './expire-notifier';
import { ExpireProofsUsecase } from './expire-proofs.usecase';
import { ExpireProofsUsecaseDb } from './expire-proofs.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const GROSS_CENTS = 1_000;
const FEE_CENTS = 59;
const REFUND_CENTS = 941;

describe.skipIf(!reachable)('expire then refund (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<Notifier>;
  let expire: ExpireProofsUsecase;
  let auctionId: string;
  let paymentIntent: string;

  async function createAwaitingAuction(deadlineAt: Date): Promise<void> {
    const athlete = await createAthlete(prisma);
    const raceEntry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const auction = await createAuction(prisma, {
      raceEntryId: raceEntry.id,
      status: 'CLOSED',
      outcome: 'AWAITING_PROOF',
      proofDeadlineAt: deadlineAt,
    });
    const bidder = await createBidder(prisma);
    const bid = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: GROSS_CENTS, status: 'WON' },
    });
    paymentIntent = `pi_${auction.id}`;
    await prisma.escrowTransaction.create({
      data: { bidId: bid.id, stripePaymentIntentId: paymentIntent, type: 'CAPTURED', amountCents: GROSS_CENTS },
    });
    auctionId = auction.id;
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    stripe = mockDeep<StripeGateway>();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    stripe.refundPaymentIntent.mockResolvedValue({ outcome: 'refunded' });
    const config = {
      get: vi.fn().mockReturnValue('http://localhost:5173'),
    } as unknown as ConfigService<EnvironmentVariables, true>;
    expire = new ExpireProofsUsecase(new ExpireProofsUsecaseDb(prisma), stripe, new ExpireNotifier(notifier, config));
    await createAwaitingAuction(new Date(Date.now() - 60_000));
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the deadline has passed with no proof', () => {
    it('refunds through stripe and forfeits the fee', async () => {
      const totals = await expire.execute(new Date());

      expect(totals).toEqual({ remindersSent: 0, forfeited: 1, deferred: 0 });
      expect(stripe.refundPaymentIntent).toHaveBeenCalledWith(
        expect.objectContaining({ paymentIntentId: paymentIntent, amountCents: REFUND_CENTS }),
      );
    });

    it('writes the outcome, the refunded row and one strike', async () => {
      await expire.execute(new Date());

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const refunded = await prisma.escrowTransaction.findMany({
        where: { stripePaymentIntentId: paymentIntent, type: 'REFUNDED' },
      });
      const strikes = await prisma.strike.findMany({ where: { triggeringAuctionId: auctionId } });

      expect(auction.outcome).toBe('FORFEITED_FEE');
      expect(auction.processingFeeCents).toBe(FEE_CENTS);
      expect(refunded).toHaveLength(1);
      expect(refunded[0].amountCents).toBe(REFUND_CENTS);
      expect(strikes).toHaveLength(1);
      expect(strikes[0].reason).toBe('proof_missed_deadline');
    });

    it('updates the athlete strike count', async () => {
      await expire.execute(new Date());

      const auction = await prisma.auction.findUniqueOrThrow({
        where: { id: auctionId },
        select: { raceEntry: { select: { athlete: { select: { strikeCount: true, isBanned: true } } } } },
      });

      expect(auction.raceEntry.athlete).toEqual({ strikeCount: 1, isBanned: false });
    });

    it('notifies the bidder and the athlete once', async () => {
      await expire.execute(new Date());

      expect(notifier.send).toHaveBeenCalledTimes(2);
      expect(notifier.send).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ kind: 'proof_expired_refund_bidder' }),
      );
      expect(notifier.send).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ kind: 'proof_expired_refund_athlete' }),
      );
    });

    it('changes nothing on a second tick', async () => {
      await expire.execute(new Date());
      notifier.send.mockClear();

      const totals = await expire.execute(new Date());

      expect(totals).toEqual({ remindersSent: 0, forfeited: 0, deferred: 0 });
      expect(notifier.send).not.toHaveBeenCalled();
      expect(stripe.refundPaymentIntent).toHaveBeenCalledTimes(1);
    });
  });

  describe('when a pending proof is past the deadline', () => {
    beforeEach(async () => {
      await prisma.sponsorshipProof.create({
        data: {
          auctionId,
          mediaKey: 'sponsorship-proofs/auction/proof.mp4',
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
          sizeBytes: 100,
          reviewStatus: 'PENDING',
        },
      });
    });

    it('leaves the auction awaiting proof', async () => {
      const totals = await expire.execute(new Date());

      expect(totals.forfeited).toBe(0);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const strikes = await prisma.strike.findMany({ where: { triggeringAuctionId: auctionId } });

      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(strikes).toHaveLength(0);
      expect(stripe.refundPaymentIntent).not.toHaveBeenCalled();
    });
  });
});
