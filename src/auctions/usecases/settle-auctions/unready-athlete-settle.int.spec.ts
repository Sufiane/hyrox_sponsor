import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import type { ConfigService } from '@nestjs/config';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { paymentRecoveryToken } from '../../../common/payment-recovery-token';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { EscrowTransactionDb } from '../../../escrow/escrow-transaction.db';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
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
import type { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import { CloseAuctionsUsecase } from '../close-auctions/close-auctions.usecase';
import { CloseAuctionsUsecaseDb } from '../close-auctions/close-auctions.usecase.db';
import { RunnerUpFallback } from './runner-up-fallback';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

const STRIKE_POLICY: BidderStrikeConfig = {
  tempBanThreshold: 3,
  permanentBanThreshold: 5,
  tempBanDays: 14,
  expiryDays: 180,
};

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const WEB_BASE_URL = 'https://app.example.com';

describe.skipIf(!reachable)('settlement with an unready athlete (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let stripe: DeepMockProxy<StripeGateway>;
  let notifier: DeepMockProxy<Notifier>;
  let close: CloseAuctionsUsecase;
  let settle: SettleAuctionsUsecase;
  let auctionId: string;
  let holdPaymentIntent: string;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    stripe = mockDeep<StripeGateway>();
    stripe.findCloseCharges.mockResolvedValue([]);
    stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    close = new CloseAuctionsUsecase(new CloseAuctionsUsecaseDb(prisma));
    const settleDb = new SettleAuctionsUsecaseDb(prisma, STRIKE_POLICY);
    const config = { get: () => WEB_BASE_URL } as unknown as ConfigService<EnvironmentVariables, true>;
    const tokens = mockDeep<PaymentRecoveryTokenService>();
    tokens.issue.mockResolvedValue(paymentRecoveryToken('header.payload.signature'));
    const settlementNotifier = new SettlementNotifier(settleDb, notifier, tokens, config);

    settle = new SettleAuctionsUsecase(
      settleDb,
      stripe,
      new EscrowTransactionService(new EscrowTransactionDb(prisma), stripe),
      settlementNotifier,
      new RunnerUpFallback(settleDb, settlementNotifier),
      config,
    );
    const athlete = await createAthlete(prisma);
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const auction = await createAuction(prisma, { raceEntryId: entry.id, closeAt: new Date(Date.now() - 1_000) });
    const bidder = await createBidder(prisma, {
      stripeCustomerId: `cus_${auction.id}`,
      defaultPaymentMethodId: 'pm_1',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
    const bid = await prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 5_000, status: 'LEADING' },
    });

    await prisma.auction.update({ where: { id: auction.id }, data: { currentLeadingBidId: bid.id } });
    holdPaymentIntent = `pi_${auction.id}`;
    await prisma.escrowTransaction.create({
      data: { bidId: bid.id, stripePaymentIntentId: holdPaymentIntent, type: 'AUTHORIZED', amountCents: 5_000 },
    });
    auctionId = auction.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete has not set up payouts', () => {
    beforeEach(async () => {
      const now = new Date();

      await close.execute(now);
      await settle.execute(now);
    });

    it('captures the hold and awaits proof', async () => {
      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.findMany({
        where: { stripePaymentIntentId: holdPaymentIntent, type: 'CAPTURED' },
      });

      expect(auction.status).toBe('CLOSED');
      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(captured).toHaveLength(1);
    });

    it('tells the athlete to set up payouts', () => {
      const athlete = notifier.send.mock.calls
        .map(([message]) => message)
        .find((message) => message.kind === 'settlement_paid_athlete');

      expect(athlete?.text).toContain(`${WEB_BASE_URL}/account/payouts`);
    });

    it('does not mention payouts to the bidder', () => {
      const bidder = notifier.send.mock.calls
        .map(([message]) => message)
        .find((message) => message.kind === 'settlement_paid_bidder');

      expect(bidder?.text).not.toContain('/account/payouts');
    });
  });
});
