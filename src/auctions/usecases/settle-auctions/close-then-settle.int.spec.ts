import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { Notifier } from '../../../notifications/notifier';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { EscrowTransactionDb } from '../../../escrow/escrow-transaction.db';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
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
import { CloseAuctionsUsecase } from '../close-auctions/close-auctions.usecase';
import { CloseAuctionsUsecaseDb } from '../close-auctions/close-auctions.usecase.db';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const TEN_MINUTES_MILLIS = 600_000;

async function runTick(close: CloseAuctionsUsecase, settle: SettleAuctionsUsecase): Promise<void> {
  const now = new Date();

  await close.execute(now);
  await settle.execute(now);
}

describe.skipIf(!reachable)('close then settle (postgres)', () => {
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
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    close = new CloseAuctionsUsecase(new CloseAuctionsUsecaseDb(prisma));
    settle = new SettleAuctionsUsecase(
      new SettleAuctionsUsecaseDb(prisma),
      stripe,
      new EscrowTransactionService(new EscrowTransactionDb(prisma), stripe),
      new SettlementNotifier(new SettleAuctionsUsecaseDb(prisma), notifier),
    );
    const auction = await createAuction(prisma, { closeAt: new Date(Date.now() - 1_000) });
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

  describe('when the hold captures', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('ends awaiting proof with a CAPTURED row on the hold', async () => {
      await runTick(close, settle);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.findMany({
        where: { stripePaymentIntentId: holdPaymentIntent, type: 'CAPTURED' },
      });

      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(auction.proofDeadlineAt).not.toBeNull();
      expect(captured).toHaveLength(1);
    });

    it('sends the paid receipt to the bidder and the start-proof notice to the athlete', async () => {
      await runTick(close, settle);

      expect(notifier.send.mock.calls.map(([message]) => message.kind).sort()).toEqual([
        'settlement_paid_athlete',
        'settlement_paid_bidder',
      ]);
    });

    it('sends nothing on a second tick', async () => {
      await runTick(close, settle);
      notifier.send.mockClear();
      await runTick(close, settle);

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when the notifier throws', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
      notifier.send.mockRejectedValue(new Error('provider down'));
    });

    it('still ends awaiting proof', async () => {
      await runTick(close, settle);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(auction.outcome).toBe('AWAITING_PROOF');
    });
  });

  describe('when the hold expired and the fresh charge is declined', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.cancelHold.mockResolvedValue(undefined);
      stripe.chargeSavedCard.mockImplementation(async () => ({
        outcome: 'declined',
        paymentIntentId: stripePaymentIntentId(`pi_new_${auctionId}`),
        reason: 'insufficient_funds',
      }));
    });

    it('ends PAYMENT_FAILED with VOIDED and FAILED rows', async () => {
      await runTick(close, settle);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const rows = await prisma.escrowTransaction.findMany({ where: { bid: { auctionId } } });

      expect(auction.outcome).toBe('PAYMENT_FAILED');
      expect(rows.map((row) => row.type).sort()).toEqual(['AUTHORIZED', 'FAILED', 'VOIDED']);
    });

    it('sends the failed notices to the bidder and the athlete', async () => {
      await runTick(close, settle);

      expect(notifier.send.mock.calls.map(([message]) => message.kind).sort()).toEqual([
        'settlement_failed_athlete',
        'settlement_failed_bidder',
      ]);
    });
  });

  describe('when stripe is down for one tick', () => {
    beforeEach(() => {
      stripe.captureHold.mockRejectedValueOnce(new Error('network')).mockResolvedValue({ outcome: 'captured' });
    });

    it('stays pending under a lease and settles once the lease lapses', async () => {
      await runTick(close, settle);

      const pending = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(pending.outcome).toBe('PAYMENT_PENDING');
      expect(pending.settlementAttempts).toBe(1);

      await prisma.auction.update({
        where: { id: auctionId },
        data: { settlementClaimedAt: new Date(Date.now() - TEN_MINUTES_MILLIS) },
      });
      await runTick(close, settle);

      const settled = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(settled.outcome).toBe('AWAITING_PROOF');
      expect(settled.settlementAttempts).toBe(2);
    });
  });
});
