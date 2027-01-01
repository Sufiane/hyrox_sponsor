import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../../../config/env.validation';
import type { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import type { RecoveryIntentStatus, StripeGateway } from '../../../stripe/stripe-gateway';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { Notifier } from '../../../notifications/notifier';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { RunnerUpFallback } from '../settle-auctions/runner-up-fallback';
import { SettleAuctionsUsecaseDb } from '../settle-auctions/settle-auctions.usecase.db';
import { SettlementNotifier } from '../settle-auctions/settlement-notifier';
import { ResolvePaymentActionsUsecase } from './resolve-payment-actions.usecase';
import { ResolvePaymentActionsUsecaseDb } from './resolve-payment-actions.usecase.db';

const STRIKE_POLICY: BidderStrikeConfig = {
  tempBanThreshold: 3,
  permanentBanThreshold: 5,
  tempBanDays: 14,
  expiryDays: 180,
};

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_HOUR_MILLIS = 3_600_000;

function intent(
  status: RecoveryIntentStatus,
  paymentIntent: string,
): Awaited<ReturnType<StripeGateway['retrieveRecoveryIntent']>> {
  return { id: stripePaymentIntentId(paymentIntent), status, clientSecret: 'secret', paymentMethodId: null };
}

describe.skipIf(!reachable)('payment action resolution (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<Notifier>;
  let resolver: ResolvePaymentActionsUsecase;
  let auctionId: string;
  let paymentIntent: string;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  afterAll(async () => {
    await database?.drop();
  });

  beforeEach(async () => {
    await prisma.auction.updateMany({
      where: { outcome: { in: ['PAYMENT_ACTION_REQUIRED', 'PAYMENT_PENDING'] } },
      data: { outcome: 'AWAITING_PROOF', paymentActionDeadlineAt: null, paymentActionIntentId: null },
    });
    stripe = mockDeep<StripeGateway>();
    stripe.cancelHold.mockResolvedValue(undefined);
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const settleDb = new SettleAuctionsUsecaseDb(prisma, STRIKE_POLICY);
    const config = { get: () => undefined } as unknown as ConfigService<EnvironmentVariables, true>;
    const settlementNotifier = new SettlementNotifier(
      settleDb,
      notifier,
      mockDeep<PaymentRecoveryTokenService>(),
      config,
    );
    resolver = new ResolvePaymentActionsUsecase(
      new ResolvePaymentActionsUsecaseDb(prisma),
      settleDb,
      stripe,
      new RunnerUpFallback(settleDb, settlementNotifier),
      settlementNotifier,
    );
  });

  async function seedWaiting(deadlineOffsetMillis: number): Promise<void> {
    const auction = await createAuction(prisma, { status: 'CLOSED', outcome: 'PAYMENT_ACTION_REQUIRED' });
    auctionId = auction.id;
    paymentIntent = `pi_action_${auction.id}`;
    await prisma.auction.update({
      where: { id: auction.id },
      data: {
        paymentActionDeadlineAt: new Date(Date.now() + deadlineOffsetMillis),
        paymentActionIntentId: paymentIntent,
      },
    });
    const bidder = await createBidder(prisma, {
      stripeCustomerId: `cus_${auction.id}`,
      defaultPaymentMethodId: 'pm_1',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
    await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 5_000, status: 'WON' },
    });
  }

  async function addRunnerUp(consent: string | null): Promise<void> {
    const bidder = await createBidder(prisma, {
      stripeCustomerId: `cus_runner_${auctionId}`,
      defaultPaymentMethodId: 'pm_2',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
    await prisma.bid.create({
      data: { auctionId, bidderId: bidder.id, amountCents: 4_000, status: 'LOST', fallbackConsentVersion: consent },
    });
  }

  async function bidStatuses(): Promise<Record<string, string>> {
    const bids = await prisma.bid.findMany({ where: { auctionId } });

    return Object.fromEntries(bids.map((bid) => [bid.amountCents, bid.status]));
  }

  async function escrowTypes(): Promise<string[]> {
    const rows = await prisma.escrowTransaction.findMany({ where: { bid: { auctionId } } });

    return rows.map((row) => row.type).sort();
  }

  describe('when the intent succeeded before the deadline', () => {
    beforeEach(async () => {
      await seedWaiting(ONE_HOUR_MILLIS);
      stripe.retrieveRecoveryIntent.mockImplementation(async () => intent('succeeded', paymentIntent));
    });

    it('ends awaiting proof with a CAPTURED row and cleared columns', async () => {
      const totals = await resolver.execute(new Date());
      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(totals.recovered).toBe(1);
      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(auction.proofDeadlineAt).not.toBeNull();
      expect(auction.paymentActionIntentId).toBeNull();
      expect(await escrowTypes()).toEqual(['CAPTURED']);
    });

    it('sends the paid receipt and the athlete notice once', async () => {
      await resolver.execute(new Date());
      await resolver.execute(new Date());

      expect(notifier.send.mock.calls.map(([message]) => message.kind).sort()).toEqual([
        'settlement_paid_athlete',
        'settlement_paid_bidder',
      ]);
    });
  });

  describe('when the deadline passed', () => {
    beforeEach(async () => {
      await seedWaiting(-ONE_HOUR_MILLIS);
      stripe.retrieveRecoveryIntent.mockImplementation(async () => intent('confirmable', paymentIntent));
    });

    describe('when a consenting runner-up exists', () => {
      beforeEach(async () => {
        await addRunnerUp('2026-12-03');
      });

      it('hands over to the runner-up and returns to payment pending', async () => {
        const totals = await resolver.execute(new Date());
        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(totals.handedOver).toBe(1);
        expect(stripe.cancelHold).toHaveBeenCalledWith(paymentIntent);
        expect(auction.outcome).toBe('PAYMENT_PENDING');
        expect(auction.paymentActionIntentId).toBeNull();
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED', 4_000: 'WON' });
        expect(await escrowTypes()).toEqual(['FAILED']);
      });
    });

    describe('when no runner-up consented', () => {
      beforeEach(async () => {
        await addRunnerUp(null);
      });

      it('ends payment failed', async () => {
        const totals = await resolver.execute(new Date());
        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(totals.expired).toBe(1);
        expect(auction.outcome).toBe('PAYMENT_FAILED');
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED', 4_000: 'LOST' });
        expect(await escrowTypes()).toEqual(['FAILED']);
      });
    });

    describe('when the bidder paid at the last second', () => {
      beforeEach(() => {
        stripe.cancelHold.mockRejectedValue(new Error('payment_intent_unexpected_state'));
        stripe.retrieveRecoveryIntent
          .mockResolvedValueOnce(intent('confirmable', paymentIntent))
          .mockResolvedValueOnce(intent('succeeded', paymentIntent));
      });

      it('settles as paid', async () => {
        const totals = await resolver.execute(new Date());
        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(totals.recovered).toBe(1);
        expect(auction.outcome).toBe('AWAITING_PROOF');
        expect(await bidStatuses()).toEqual({ 5_000: 'WON' });
        expect(await escrowTypes()).toEqual(['CAPTURED']);
      });
    });
  });
});
