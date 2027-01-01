import type { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { paymentRecoveryToken } from '../../../common/payment-recovery-token';
import type { PaymentRecoveryTokenService } from '../../payment-recovery-token.service';
import { cents } from '../../../common/money';
import { StripeUnavailableError } from '../../../common/stripe-errors';
import { Notifier } from '../../../notifications/notifier';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import { EscrowTransactionDb } from '../../../escrow/escrow-transaction.db';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { IntentSnapshot, RecoveryIntentStatus, StripeGateway } from '../../../stripe/stripe-gateway';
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
import { ResolvePaymentActionsUsecase } from '../resolve-payment-actions/resolve-payment-actions.usecase';
import { ResolvePaymentActionsUsecaseDb } from '../resolve-payment-actions/resolve-payment-actions.usecase.db';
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
const TEN_MINUTES_MILLIS = 600_000;
const ONE_HOUR_MILLIS = 3_600_000;

function earlierRequiresAction(paymentIntent: string): IntentSnapshot {
  return {
    id: stripePaymentIntentId(paymentIntent),
    status: 'requires_action',
    amountCents: cents(5_000),
    refundedCents: cents(0),
    disputed: false,
    dispute: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    origin: { kind: 'unknown' },
  };
}

function recoveryIntent(
  status: RecoveryIntentStatus,
  paymentIntent: string,
): Awaited<ReturnType<StripeGateway['retrieveRecoveryIntent']>> {
  return { id: stripePaymentIntentId(paymentIntent), status, clientSecret: 'secret', paymentMethodId: null };
}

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
  let resolve: ResolvePaymentActionsUsecase;
  let auctionId: string;
  let holdPaymentIntent: string;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    await prisma.auction.updateMany({
      where: { outcome: { in: ['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED'] } },
      data: { outcome: 'AWAITING_PROOF', paymentActionDeadlineAt: null, paymentActionIntentId: null },
    });
    stripe = mockDeep<StripeGateway>();
    stripe.findCloseCharges.mockResolvedValue([]);
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    close = new CloseAuctionsUsecase(new CloseAuctionsUsecaseDb(prisma));
    const settleDb = new SettleAuctionsUsecaseDb(prisma, STRIKE_POLICY);
    const config = { get: () => 'https://app.example.com' } as unknown as ConfigService<EnvironmentVariables, true>;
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
    resolve = new ResolvePaymentActionsUsecase(
      new ResolvePaymentActionsUsecaseDb(prisma),
      settleDb,
      stripe,
      new RunnerUpFallback(settleDb, settlementNotifier),
      settlementNotifier,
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

  async function addRunnerUp(amountCents: number, consent: string | null): Promise<string> {
    const bidder = await createBidder(prisma, {
      stripeCustomerId: `cus_${amountCents}_${auctionId}`,
      defaultPaymentMethodId: 'pm_1',
      cardBrand: 'visa',
      cardLast4: '4242',
    });
    const bid = await prisma.bid.create({
      data: {
        auctionId,
        bidderId: bidder.id,
        amountCents,
        status: 'OUTBID',
        fallbackConsentVersion: consent,
      },
    });

    return bid.id;
  }

  async function bidStatuses(): Promise<Record<string, string>> {
    const bids = await prisma.bid.findMany({ where: { auctionId } });

    return Object.fromEntries(bids.map((bid) => [bid.amountCents, bid.status]));
  }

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

  describe('when the winner declines', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.cancelHold.mockResolvedValue(undefined);
    });

    describe('when the runner-up consented and pays', () => {
      let runnerUpBidId: string;

      beforeEach(async () => {
        runnerUpBidId = await addRunnerUp(4_000, '2026-12-03');
        stripe.chargeSavedCard.mockImplementation(async (charge) =>
          charge.amountCents === 5_000
            ? { outcome: 'declined', paymentIntentId: stripePaymentIntentId(`pi_declined_${auctionId}`), reason: 'x' }
            : { outcome: 'charged', paymentIntentId: stripePaymentIntentId(`pi_runner_${charge.bidId}`) },
        );
      });

      it('hands over on the first tick and keeps the auction pending', async () => {
        await runTick(close, settle);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_PENDING');
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED', 4_000: 'WON' });
      });

      it('charges the runner-up their own bid on the second tick', async () => {
        await runTick(close, settle);
        await runTick(close, settle);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
        const captured = await prisma.escrowTransaction.findMany({ where: { bidId: runnerUpBidId, type: 'CAPTURED' } });

        expect(stripe.chargeSavedCard).toHaveBeenLastCalledWith(
          expect.objectContaining({ bidId: runnerUpBidId, amountCents: 4_000 }),
        );
        expect(auction.outcome).toBe('AWAITING_PROOF');
        expect(captured).toHaveLength(1);
      });

      it('tells only the failed bidder about the handover', async () => {
        await runTick(close, settle);

        expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual(['settlement_failed_bidder']);
      });

      it('sends the fallback receipt and the athlete paid notice on the second tick', async () => {
        await runTick(close, settle);
        notifier.send.mockClear();

        await runTick(close, settle);

        expect(notifier.send.mock.calls.map(([message]) => message.kind).sort()).toEqual([
          'settlement_fallback_paid_bidder',
          'settlement_paid_athlete',
        ]);
      });
    });

    describe('when the runner-up declines too', () => {
      beforeEach(async () => {
        await addRunnerUp(4_000, '2026-12-03');
        stripe.chargeSavedCard.mockImplementation(async (charge) => ({
          outcome: 'declined',
          paymentIntentId: stripePaymentIntentId(`pi_declined_${charge.bidId}`),
          reason: 'x',
        }));
      });

      it('ends PAYMENT_FAILED with no WON bid', async () => {
        await runTick(close, settle);
        await runTick(close, settle);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_FAILED');
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED', 4_000: 'PAYMENT_FAILED' });
      });

      it('sends the fallback failed notice and the athlete failed notice on the final tick', async () => {
        await runTick(close, settle);
        notifier.send.mockClear();

        await runTick(close, settle);

        expect(notifier.send.mock.calls.map(([message]) => message.kind).sort()).toEqual([
          'settlement_failed_athlete',
          'settlement_fallback_failed_bidder',
        ]);
      });
    });

    describe('when the runner-up did not consent', () => {
      beforeEach(async () => {
        await addRunnerUp(4_000, null);
        stripe.chargeSavedCard.mockResolvedValue({
          outcome: 'declined',
          paymentIntentId: stripePaymentIntentId(`pi_declined_${auctionId}`),
          reason: 'x',
        });
      });

      it('ends PAYMENT_FAILED and charges only the winner', async () => {
        await runTick(close, settle);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_FAILED');
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED', 4_000: 'LOST' });
        expect(stripe.chargeSavedCard).toHaveBeenCalledTimes(1);
      });
    });

    describe('when every bidder in a long chain declines', () => {
      beforeEach(async () => {
        await addRunnerUp(4_000, '2026-12-03');
        await addRunnerUp(3_000, '2026-12-03');
        await addRunnerUp(2_000, '2026-12-03');
        stripe.chargeSavedCard.mockImplementation(async (charge) => ({
          outcome: 'declined',
          paymentIntentId: stripePaymentIntentId(`pi_declined_${charge.bidId}`),
          reason: 'x',
        }));
      });

      it('stops after three payer attempts', async () => {
        await runTick(close, settle);
        await runTick(close, settle);
        await runTick(close, settle);
        await runTick(close, settle);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_FAILED');
        expect(await bidStatuses()).toEqual({
          5_000: 'PAYMENT_FAILED',
          4_000: 'PAYMENT_FAILED',
          3_000: 'PAYMENT_FAILED',
          2_000: 'LOST',
        });
        expect(stripe.chargeSavedCard).toHaveBeenCalledTimes(3);
      });
    });
  });

  describe('when the bidder changes their card after a transient charge failure', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.cancelHold.mockResolvedValue(undefined);
      stripe.chargeSavedCard
        .mockRejectedValueOnce(new StripeUnavailableError())
        .mockResolvedValue({ outcome: 'charged', paymentIntentId: stripePaymentIntentId(`pi_new_${auctionId}`) });
    });

    it('retries the pinned card and ends awaiting proof with a CAPTURED row', async () => {
      await runTick(close, settle);

      const pending = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(pending.outcome).toBe('PAYMENT_PENDING');

      const bid = await prisma.bid.findFirstOrThrow({ where: { auctionId } });
      await prisma.bidder.update({ where: { id: bid.bidderId }, data: { defaultPaymentMethodId: 'pm_2' } });
      await prisma.auction.update({
        where: { id: auctionId },
        data: { settlementClaimedAt: new Date(Date.now() - TEN_MINUTES_MILLIS) },
      });
      await runTick(close, settle);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.findMany({ where: { bidId: bid.id, type: 'CAPTURED' } });
      const pinned = await prisma.bid.findUniqueOrThrow({ where: { id: bid.id } });
      const chargedCards = stripe.chargeSavedCard.mock.calls.map(([charge]) => charge.paymentMethodId);

      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(chargedCards).toEqual(['pm_1', 'pm_1']);
      expect(captured).toHaveLength(1);
      expect(pinned.closeChargePaymentMethodId).toBe('pm_1');
    });
  });

  describe('when a fresh charge is processing and later succeeds', () => {
    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.cancelHold.mockResolvedValue(undefined);
      stripe.chargeSavedCard.mockResolvedValue({
        outcome: 'processing',
        paymentIntentId: stripePaymentIntentId(`pi_slow_${auctionId}`),
      });
    });

    it('waits, then adopts the same intent without charging again', async () => {
      await runTick(close, settle);

      const pending = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

      expect(pending.outcome).toBe('PAYMENT_PENDING');

      stripe.findCloseCharges.mockResolvedValue([
        {
          id: stripePaymentIntentId(`pi_slow_${auctionId}`),
          status: 'succeeded',
          amountCents: cents(5_000),
          refundedCents: cents(0),
          disputed: false,
          dispute: null,
          createdAt: new Date('2026-12-01T00:00:00.000Z'),
          origin: { kind: 'unknown' },
        },
      ]);
      await prisma.auction.update({
        where: { id: auctionId },
        data: { settlementClaimedAt: new Date(Date.now() - TEN_MINUTES_MILLIS) },
      });
      await runTick(close, settle);

      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const captured = await prisma.escrowTransaction.findMany({ where: { bid: { auctionId }, type: 'CAPTURED' } });

      expect(auction.outcome).toBe('AWAITING_PROOF');
      expect(captured.map((row) => row.stripePaymentIntentId)).toEqual([`pi_slow_${auctionId}`]);
      expect(stripe.chargeSavedCard).toHaveBeenCalledTimes(1);
    });
  });

  describe('when an earlier close charge was refunded more than 72 hours ago', () => {
    const SEVENTY_THREE_HOURS_MILLIS = 262_800_000;

    beforeEach(() => {
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.cancelHold.mockResolvedValue(undefined);
      stripe.chargeSavedCard.mockRejectedValueOnce(new StripeUnavailableError());
    });

    async function findRefundedChargeAfterFirstTick(): Promise<void> {
      await runTick(close, settle);
      stripe.chargeSavedCard.mockClear();
      stripe.findCloseCharges.mockResolvedValue([
        {
          ...earlierRequiresAction(`pi_refunded_${auctionId}`),
          status: 'succeeded',
          refundedCents: cents(5_000),
          createdAt: new Date(Date.now() - SEVENTY_THREE_HOURS_MILLIS),
        },
      ]);
      await prisma.auction.update({
        where: { id: auctionId },
        data: { settlementClaimedAt: new Date(Date.now() - TEN_MINUTES_MILLIS) },
      });
    }

    describe('when a consenting runner-up exists', () => {
      beforeEach(async () => {
        await addRunnerUp(4_000, '2026-12-03');
        await findRefundedChargeAfterFirstTick();
      });

      it('hands over to the runner-up and goes back to payment pending', async () => {
        await runTick(close, settle);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_PENDING');
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED', 4_000: 'WON' });
        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });
    });

    describe('when nobody can take over', () => {
      beforeEach(async () => {
        await findRefundedChargeAfterFirstTick();
      });

      it('ends payment failed', async () => {
        await runTick(close, settle);

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_FAILED');
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED' });
      });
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

  describe('when the card needs authentication', () => {
    let chargePaymentIntent: string;

    beforeEach(() => {
      chargePaymentIntent = `pi_sca_${auctionId}`;
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.cancelHold.mockResolvedValue(undefined);
      stripe.chargeSavedCard.mockImplementation(async () => ({
        outcome: 'authentication_required',
        paymentIntentId: stripePaymentIntentId(chargePaymentIntent),
      }));
    });

    async function expectWaiting(): Promise<void> {
      const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
      const bids = await prisma.bid.findMany({ where: { auctionId } });

      expect(auction.outcome).toBe('PAYMENT_ACTION_REQUIRED');
      expect(bids.map((bid) => bid.status)).toEqual(['WON']);
      expect(auction.paymentActionIntentId).toBe(chargePaymentIntent);
      expect(auction.paymentActionDeadlineAt).not.toBeNull();
      expect(auction.settlementClaimedAt).toBeNull();
      expect(stripe.cancelHold).not.toHaveBeenCalledWith(chargePaymentIntent);
      expect(notifier.send.mock.calls.map(([message]) => message.kind)).toEqual(['settlement_action_required_bidder']);
    }

    it('waits for the bidder and mails only the bidder', async () => {
      await runTick(close, settle);

      await expectWaiting();
    });

    it('sends nothing more on the next tick', async () => {
      await runTick(close, settle);
      notifier.send.mockClear();
      await runTick(close, settle);

      expect(notifier.send).not.toHaveBeenCalled();
    });

    describe('when the bidder authenticates in time', () => {
      it('ends awaiting proof with a CAPTURED row', async () => {
        await runTick(close, settle);
        stripe.retrieveRecoveryIntent.mockImplementation(async () => recoveryIntent('succeeded', chargePaymentIntent));

        const totals = await resolve.execute(new Date());
        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });
        const captured = await prisma.escrowTransaction.findMany({
          where: { stripePaymentIntentId: chargePaymentIntent, type: 'CAPTURED' },
        });

        expect(totals.recovered).toBe(1);
        expect(auction.outcome).toBe('AWAITING_PROOF');
        expect(captured).toHaveLength(1);
      });
    });

    describe('when the deadline passes and a consenting runner-up exists', () => {
      it('hands over and goes back to payment pending with the columns cleared', async () => {
        await addRunnerUp(4_000, '2026-12-03');
        await runTick(close, settle);
        await prisma.auction.update({
          where: { id: auctionId },
          data: { paymentActionDeadlineAt: new Date(Date.now() - ONE_HOUR_MILLIS) },
        });
        stripe.retrieveRecoveryIntent.mockImplementation(async () =>
          recoveryIntent('confirmable', chargePaymentIntent),
        );

        await resolve.execute(new Date());

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_PENDING');
        expect(auction.paymentActionIntentId).toBeNull();
        expect(auction.paymentActionDeadlineAt).toBeNull();
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED', 4_000: 'WON' });
      });
    });

    describe('when the deadline passes and nobody can take over', () => {
      it('ends payment failed', async () => {
        await runTick(close, settle);
        await prisma.auction.update({
          where: { id: auctionId },
          data: { paymentActionDeadlineAt: new Date(Date.now() - ONE_HOUR_MILLIS) },
        });
        stripe.retrieveRecoveryIntent.mockImplementation(async () =>
          recoveryIntent('confirmable', chargePaymentIntent),
        );

        await resolve.execute(new Date());

        const auction = await prisma.auction.findUniqueOrThrow({ where: { id: auctionId } });

        expect(auction.outcome).toBe('PAYMENT_FAILED');
        expect(await bidStatuses()).toEqual({ 5_000: 'PAYMENT_FAILED' });
      });
    });

    describe('when an earlier close charge already needs authentication', () => {
      it('waits on that intent without creating a second one', async () => {
        stripe.chargeSavedCard.mockRejectedValueOnce(new StripeUnavailableError());
        await runTick(close, settle);
        stripe.chargeSavedCard.mockClear();
        stripe.findCloseCharges.mockResolvedValue([earlierRequiresAction(chargePaymentIntent)]);
        await prisma.auction.update({
          where: { id: auctionId },
          data: { settlementClaimedAt: new Date(Date.now() - TEN_MINUTES_MILLIS) },
        });

        await runTick(close, settle);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
        await expectWaiting();
      });
    });
  });
});
