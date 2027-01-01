import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import type { ConfigService } from '@nestjs/config';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId as toAuctionId, staffId as toStaffId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { paymentRecoveryToken } from '../../../common/payment-recovery-token';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { StripeGateway } from '../../../stripe/stripe-gateway';
import { createAuction, createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import type { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import { RunnerUpFallback } from '../settle-auctions/runner-up-fallback';
import { SettleAuctionsUsecaseDb } from '../settle-auctions/settle-auctions.usecase.db';
import { SettlementNotifier } from '../settle-auctions/settlement-notifier';
import { ResolveStuckSettlementUsecase } from './resolve-stuck-settlement.usecase';

const STRIKE_POLICY: BidderStrikeConfig = {
  tempBanThreshold: 3,
  permanentBanThreshold: 5,
  tempBanDays: 14,
  expiryDays: 180,
};

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const staffId = toStaffId('staff-1');

describe.skipIf(!reachable)('adopt a won-dispute charge (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<Notifier>;
  let usecase: ResolveStuckSettlementUsecase;
  let auctionId: string;
  let chargePi: ReturnType<typeof stripePaymentIntentId>;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    stripe = mockDeep<StripeGateway>();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const db = new SettleAuctionsUsecaseDb(prisma, STRIKE_POLICY);
    const config = { get: () => 'https://app.example.com' } as unknown as ConfigService<EnvironmentVariables, true>;
    const tokens = mockDeep<PaymentRecoveryTokenService>();
    tokens.issue.mockResolvedValue(paymentRecoveryToken('header.payload.signature'));
    const settlementNotifier = new SettlementNotifier(db, notifier, tokens, config);
    usecase = new ResolveStuckSettlementUsecase(
      db,
      stripe,
      new RunnerUpFallback(db, settlementNotifier),
      settlementNotifier,
    );
    const auction = await createAuction(prisma, {
      status: 'CLOSED',
      outcome: 'PAYMENT_PENDING',
      closeAt: new Date(Date.now() - 3_600_000),
      settlementAttempts: 1,
    });
    const bidder = await createBidder(prisma, {
      stripeCustomerId: `cus_${auction.id}`,
      defaultPaymentMethodId: 'pm_1',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
    const bid = await prisma.bid.create({
      data: {
        auctionId: auction.id,
        bidderId: bidder.id,
        amountCents: 5_000,
        status: 'WON',
        closeChargePaymentMethodId: 'pm_1',
      },
    });
    await prisma.auction.update({ where: { id: auction.id }, data: { currentLeadingBidId: bid.id } });
    auctionId = auction.id;
    chargePi = stripePaymentIntentId(`pi_${auction.id}`);
    stripe.findCloseCharges.mockResolvedValue([
      {
        id: chargePi,
        status: 'succeeded',
        amountCents: cents(5_000),
        refundedCents: cents(0),
        disputed: true,
        dispute: null,
        createdAt: new Date('2026-12-01T00:00:00.000Z'),
        origin: { kind: 'unknown' },
      },
    ]);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when staff adopt the disputed but sound charge', () => {
    it('ends awaiting proof with one CAPTURED row on the charge', async () => {
      await usecase.adopt(toAuctionId(auctionId), chargePi, staffId, new Date());

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.findMany({
        where: { stripePaymentIntentId: chargePi, type: 'CAPTURED' },
      });

      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(auction.proofDeadlineAt).not.toBeNull();
      expect(auction.settlementClaimedAt).toBeNull();
      expect(captured).toHaveLength(1);
    });

    it('sends the paid notices once', async () => {
      await usecase.adopt(toAuctionId(auctionId), chargePi, staffId, new Date());

      expect(notifier.send.mock.calls.map(([message]) => message.kind).sort()).toEqual([
        'settlement_paid_athlete',
        'settlement_paid_bidder',
      ]);
    });
  });

  describe('when the same adopt is repeated', () => {
    it('rejects with settlement_not_waiting', async () => {
      await usecase.adopt(toAuctionId(auctionId), chargePi, staffId, new Date());

      await expect(usecase.adopt(toAuctionId(auctionId), chargePi, staffId, new Date())).rejects.toThrow(
        'settlement_not_waiting',
      );
    });
  });
});
