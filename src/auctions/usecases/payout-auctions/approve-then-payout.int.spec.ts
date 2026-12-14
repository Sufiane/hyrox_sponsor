import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { Notifier } from '../../../notifications/notifier';
import { cents } from '../../../common/money';
import { stripeTransferId } from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { StripeGateway } from '../../../stripe/stripe-gateway';
import {
  createAthlete,
  createAuction,
  createBidder,
  createRace,
  createRaceEntry,
} from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { PayoutAuctionsUsecase } from './payout-auctions.usecase';
import { PayoutAuctionsUsecaseDb } from './payout-auctions.usecase.db';
import { PayoutNotifier } from './payout-notifier';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const GROSS_CENTS = 10_000;
const COMMISSION_CENTS = 1_500;
const NET_CENTS = 8_500;

describe.skipIf(!reachable)('approve then payout (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<Notifier>;
  let payout: PayoutAuctionsUsecase;
  let auctionId: string;
  let athleteId: string;
  let paymentIntent: string;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    await prisma.auction.updateMany({ where: { outcome: 'PROOF_APPROVED' }, data: { outcome: 'AWAITING_PROOF' } });
    await prisma.athlete.updateMany({ data: { stripeConnectAccountId: null } });
    stripe = mockDeep<StripeGateway>();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    stripe.findTransferForAuction.mockResolvedValue(null);
    stripe.retrieveIntent.mockImplementation(async (paymentIntentId) => ({
      id: paymentIntentId,
      status: 'succeeded',
      amountCents: cents(GROSS_CENTS),
      refundedCents: cents(0),
      disputed: false,
      dispute: null,
      createdAt: new Date(),
      origin: { kind: 'unknown' },
    }));
    stripe.createTransfer.mockImplementation(async (input) => ({
      outcome: 'transferred',
      transferId: stripeTransferId(`tr_${input.auctionId}`),
    }));
    const db = new PayoutAuctionsUsecaseDb(prisma);
    payout = new PayoutAuctionsUsecase(db, stripe, new PayoutNotifier(notifier));
    const athlete = await createAthlete(prisma);
    const race = await createRace(prisma, { name: 'Hyrox Berlin' });
    const raceEntry = await createRaceEntry(prisma, { athleteId: athlete.id, raceId: race.id });
    const auction = await createAuction(prisma, {
      raceEntryId: raceEntry.id,
      status: 'CLOSED',
      outcome: 'PROOF_APPROVED',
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
    athleteId = athlete.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete has not verified email or completed connect', () => {
    it('stays PROOF_APPROVED with no transfer and no payout email', async () => {
      const totals = await payout.execute(new Date());

      expect(totals).toEqual({ paidOut: 0, deferred: 0 });
      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(auction.outcome).toBe('PROOF_APPROVED');
      expect(auction.stripeTransferId).toBeNull();
      expect(stripe.createTransfer).not.toHaveBeenCalled();
      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when the athlete verifies email and completes connect', () => {
    beforeEach(async () => {
      await payout.execute(new Date());
      await prisma.athlete.update({
        where: { id: athleteId },
        data: {
          emailVerifiedAt: new Date(),
          stripeConnectAccountId: 'acct_payout_1',
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        },
      });
    });

    it('transfers the net amount and completes on the next tick', async () => {
      const totals = await payout.execute(new Date());

      expect(totals).toEqual({ paidOut: 1, deferred: 0 });
      expect(stripe.createTransfer).toHaveBeenCalledWith(
        expect.objectContaining({
          auctionId,
          paymentIntentId: paymentIntent,
          destinationAccountId: 'acct_payout_1',
          grossAmountCents: GROSS_CENTS,
          commissionCents: COMMISSION_CENTS,
          payoutCents: NET_CENTS,
        }),
      );
    });

    it('writes the commission, transfer id and gross lifetime total', async () => {
      await payout.execute(new Date());

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const athlete = await prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } });

      expect(auction.outcome).toBe('COMPLETED');
      expect(auction.commissionCents).toBe(COMMISSION_CENTS);
      expect(auction.stripeTransferId).toBe(`tr_${auctionId}`);
      expect(auction.paidOutAt).not.toBeNull();
      expect(athlete.lifetimeSponsorshipCents).toBe(GROSS_CENTS);
    });

    it('sends the payout email once', async () => {
      await payout.execute(new Date());

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'payout_sent_athlete',
          idempotencyKey: `${auctionId}:payout_sent_athlete`,
        }),
      );
    });

    it('sends nothing on a second tick', async () => {
      await payout.execute(new Date());
      notifier.send.mockClear();

      const totals = await payout.execute(new Date());

      expect(totals).toEqual({ paidOut: 0, deferred: 0 });
      expect(notifier.send).not.toHaveBeenCalled();
      expect(stripe.createTransfer).toHaveBeenCalledTimes(1);
    });
  });
});
