import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { type Mock, type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId as toAuctionId, bidderId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import {
  StripeIdempotencyConflictError,
  StripeRejectedError,
  StripeUnavailableError,
} from '../../../common/stripe-errors';
import { stripeCustomerId, stripePaymentIntentId, stripePaymentMethodId } from '../../../common/stripe-ids';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import { StripeGateway, type IntentSnapshot, type IntentStatus } from '../../../stripe/stripe-gateway';
import { BATCH_SIZE } from '../../process-in-batches';
import { RunnerUpFallback } from './runner-up-fallback';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb, type Settlement } from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

const now = new Date('2026-11-09T06:00:00Z');
const staleBefore = new Date('2026-11-09T05:55:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const proofDeadlineAt = new Date('2026-11-16T15:00:00Z');
const auctionId = toAuctionId('auction-1');
const bidId = toBidId('bid-1');
const holdPi = stripePaymentIntentId('pi_hold');
const chargePi = stripePaymentIntentId('pi_charge');
const noTotals = { paid: 0, paymentFailed: 0, handedOver: 0, deferred: 0, actionRequired: 0 };
const winner = { bidId, bidderId: bidderId('bidder-1'), amountCents: cents(5_000) };

function fellBackFrom(failedCharge: object | null, struck = false): object {
  return {
    settlement: expect.objectContaining({ auctionId }),
    failedBid: winner,
    failedCharge,
    strikeReason: struck ? 'payment_failed' : undefined,
  };
}

function settlement(overrides: Partial<Settlement> = {}): Settlement {
  return {
    auctionId,
    raceDate,
    attempt: 1,
    winner,
    card: { customerId: stripeCustomerId('cus_1'), paymentMethodId: stripePaymentMethodId('pm_1') },
    pinnedCard: null,
    hold: { paymentIntentId: holdPi, amountCents: cents(5_000), captureBefore: new Date('2026-11-12T00:00:00Z') },
    staleHolds: [],
    ...overrides,
  };
}

function earlier(status: IntentStatus, overrides: Partial<IntentSnapshot> = {}): IntentSnapshot {
  return {
    id: chargePi,
    status,
    amountCents: cents(5_000),
    refundedCents: cents(0),
    disputed: false,
    dispute: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    origin: { kind: 'unknown' },
    ...overrides,
  };
}

describe('SettleAuctionsUsecase', () => {
  let db: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let escrow: DeepMockProxy<EscrowTransactionService>;
  let notifier: DeepMockProxy<SettlementNotifier>;
  let fallback: DeepMockProxy<RunnerUpFallback>;
  let config: { get: Mock };
  let usecase: SettleAuctionsUsecase;
  let error: MockInstance;
  let warn: MockInstance;
  let log: MockInstance;

  beforeEach(async () => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    db = mockDeep<SettleAuctionsUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    escrow = mockDeep<EscrowTransactionService>();
    notifier = mockDeep<SettlementNotifier>();
    fallback = mockDeep<RunnerUpFallback>();
    config = { get: vi.fn().mockReturnValue('https://app.example.com') };
    fallback.fallBackFrom.mockResolvedValue('exhausted');
    notifier.notify.mockResolvedValue(undefined);
    const moduleRef = await Test.createTestingModule({
      providers: [
        SettleAuctionsUsecase,
        { provide: SettleAuctionsUsecaseDb, useValue: db },
        { provide: StripeGateway, useValue: stripe },
        { provide: EscrowTransactionService, useValue: escrow },
        { provide: SettlementNotifier, useValue: notifier },
        { provide: RunnerUpFallback, useValue: fallback },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();
    usecase = moduleRef.get(SettleAuctionsUsecase);
    db.findPending.mockResolvedValueOnce([auctionId]).mockResolvedValue([]);
    db.claim.mockResolvedValue(true);
    db.markPaid.mockResolvedValue(true);
    db.markPaymentFailed.mockResolvedValue(true);
    db.pinCloseChargeCard.mockImplementation(async (_bidId, paymentMethodId) => paymentMethodId);
    escrow.releaseHold.mockResolvedValue(undefined);
    stripe.findCloseCharges.mockResolvedValue([]);
  });

  afterEach(() => {
    error.mockRestore();
    warn.mockRestore();
    log.mockRestore();
  });

  it('looks for pending auctions whose lease is older than five minutes', async () => {
    db.loadSettlement.mockResolvedValue(settlement());
    stripe.captureHold.mockResolvedValue({ outcome: 'captured' });

    await usecase.execute(now);

    expect(db.findPending).toHaveBeenCalledWith(staleBefore, null, BATCH_SIZE);
    expect(db.claim).toHaveBeenCalledWith(auctionId, now, staleBefore);
  });

  describe('when another instance holds the lease', () => {
    beforeEach(() => {
      db.claim.mockResolvedValue(false);
    });

    it('touches neither stripe nor the settlement', async () => {
      const totals = await usecase.execute(now);

      expect(db.loadSettlement).not.toHaveBeenCalled();
      expect(stripe.captureHold).not.toHaveBeenCalled();
      expect(totals).toEqual({ paid: 0, paymentFailed: 0, handedOver: 0, deferred: 0, actionRequired: 0 });
    });
  });

  describe('when the winner hold captures', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement());
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('captures the winning amount on the hold', async () => {
      await usecase.execute(now);

      expect(stripe.captureHold).toHaveBeenCalledWith(holdPi, 5_000);
    });

    it('marks the auction paid with the proof deadline 48 hours after the race', async () => {
      await usecase.execute(now);

      expect(db.markPaid).toHaveBeenCalledWith({
        auctionId,
        bidId,
        paymentIntentId: holdPi,
        amountCents: 5_000,
        proofDeadlineAt,
      });
    });

    it('does not charge the card', async () => {
      await usecase.execute(now);

      expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
    });

    it('counts it paid', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 1,
        paymentFailed: 0,
        handedOver: 0,
        deferred: 0,
        actionRequired: 0,
      });
    });

    describe('when another writer settled it first', () => {
      beforeEach(() => {
        db.markPaid.mockResolvedValue(false);
      });

      it('counts nothing', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });
      });

      it('logs the already collected money at error level with auction, bid and intent', async () => {
        await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
        expect(error).toHaveBeenCalledWith(expect.stringContaining('bid-1'));
        expect(error).toHaveBeenCalledWith(expect.stringContaining('pi_hold'));
      });

      it('starts the log line with the stable code', async () => {
        await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(
          expect.stringMatching(/^settlement_cas_lost_after_capture: Auction auction-1 /),
        );
      });
    });

    describe('when marking paid throws', () => {
      beforeEach(() => {
        db.markPaid.mockRejectedValue(new Error('db down'));
      });

      it('counts it deferred, not paid', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 1,
          actionRequired: 0,
        });
      });

      it('writes no second terminal state', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });
    });
  });

  describe('when claiming throws', () => {
    beforeEach(() => {
      db.claim.mockRejectedValue(new Error('db down'));
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 0,
        paymentFailed: 0,
        handedOver: 0,
        deferred: 1,
        actionRequired: 0,
      });
    });

    it('logs the deferral without an attempt count', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      expect(error).not.toHaveBeenCalledWith(expect.stringContaining('attempt'));
    });
  });

  describe('when finding pending auctions throws', () => {
    beforeEach(() => {
      db.findPending.mockReset();
      db.findPending.mockRejectedValue(new Error('db down'));
    });

    it('rejects so the scheduler sees the failure', async () => {
      await expect(usecase.execute(now)).rejects.toThrow('db down');
    });
  });

  describe('when stripe is unavailable', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ attempt: 3 }));
      stripe.captureHold.mockRejectedValue(new StripeUnavailableError());
    });

    it('writes no terminal state', async () => {
      await usecase.execute(now);

      expect(db.markPaid).not.toHaveBeenCalled();
      expect(fallback.fallBackFrom).not.toHaveBeenCalled();
    });

    it('counts it deferred', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 0,
        paymentFailed: 0,
        handedOver: 0,
        deferred: 1,
        actionRequired: 0,
      });
    });

    it('logs the auction and the attempt at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
      expect(error).toHaveBeenCalledWith(expect.stringContaining('attempt 3'));
    });
  });

  describe('when loading one auction throws', () => {
    beforeEach(() => {
      db.findPending.mockReset();
      db.findPending.mockResolvedValueOnce([auctionId, toAuctionId('auction-2')]).mockResolvedValue([]);
      db.loadSettlement
        .mockRejectedValueOnce(new Error('db down'))
        .mockResolvedValueOnce(settlement({ auctionId: toAuctionId('auction-2') }));
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('still settles the next auction', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 1,
        paymentFailed: 0,
        handedOver: 0,
        deferred: 1,
        actionRequired: 0,
      });
    });
  });

  describe('when the auction disappeared after the claim', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(null);
    });

    it('counts nothing', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 0,
        paymentFailed: 0,
        handedOver: 0,
        deferred: 0,
        actionRequired: 0,
      });
    });
  });

  describe('when the first page is full', () => {
    beforeEach(() => {
      const fullPage = Array.from({ length: BATCH_SIZE }, (_, index) => toAuctionId(`auction-${index}`));
      db.findPending.mockReset();
      db.findPending.mockResolvedValueOnce(fullPage).mockResolvedValue([]);
      db.claim.mockResolvedValue(false);
    });

    it('fetches the next page after the last auction id', async () => {
      await usecase.execute(now);

      expect(db.findPending).toHaveBeenNthCalledWith(2, staleBefore, `auction-${BATCH_SIZE - 1}`, BATCH_SIZE);
    });
  });

  describe('when the winner hold is no longer capturable', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement());
      stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'charge_expired_for_capture' });
      stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
    });

    it('releases the old hold before charging', async () => {
      await usecase.execute(now);

      expect(escrow.releaseHold).toHaveBeenCalledWith({ bidId, paymentIntentId: holdPi, amountCents: 5_000 });
      expect(escrow.releaseHold.mock.invocationCallOrder[0]).toBeLessThan(
        stripe.chargeSavedCard.mock.invocationCallOrder[0],
      );
    });

    it('charges the saved card for the winning amount', async () => {
      await usecase.execute(now);

      expect(stripe.chargeSavedCard).toHaveBeenCalledWith({
        customerId: 'cus_1',
        paymentMethodId: 'pm_1',
        amountCents: 5_000,
        auctionId,
        bidId,
        bidderId: 'bidder-1',
      });
    });

    it('marks the auction paid with the new intent', async () => {
      await usecase.execute(now);

      expect(db.markPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
    });

    it('logs the unavailable hold as a warning', async () => {
      await usecase.execute(now);

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('charge_expired_for_capture'));
    });

    describe('when the hold expired', () => {
      it('logs the coded fallback line', async () => {
        await usecase.execute(now);

        expect(log).toHaveBeenCalledWith(
          `settlement_hold_fallback_charge auction=${auctionId} bid=${bidId} reason=hold_expired`,
        );
      });
    });

    describe('when the capture failed with a card error', () => {
      beforeEach(() => {
        stripe.captureHold.mockResolvedValue({ outcome: 'hold_unavailable', reason: 'card_declined' });
      });

      it('releases the hold then charges a fresh intent', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 1,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });

        expect(escrow.releaseHold).toHaveBeenCalledTimes(1);
        expect(stripe.chargeSavedCard).toHaveBeenCalledTimes(1);
      });

      it('logs the coded fallback line', async () => {
        await usecase.execute(now);

        expect(log).toHaveBeenCalledWith(
          `settlement_hold_fallback_charge auction=${auctionId} bid=${bidId} reason=hold_unavailable`,
        );
      });
    });

    describe('when the release fails', () => {
      beforeEach(() => {
        escrow.releaseHold.mockRejectedValue(new StripeUnavailableError());
      });

      it('does not charge the card', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });

      it('writes no terminal state', async () => {
        await usecase.execute(now);

        expect(db.markPaid).not.toHaveBeenCalled();
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });

      it('counts it deferred', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 1,
          actionRequired: 0,
        });
      });
    });

    describe('when the new charge is declined with an intent', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({
          outcome: 'declined',
          paymentIntentId: chargePi,
          reason: 'insufficient_funds',
        });
      });

      it('marks payment failed with the new intent', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith(
          fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }, true),
        );
      });
    });

    describe('when the bidder has no saved card', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ card: null }));
      });

      it('charges no strike', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
      });

      it('releases the hold and marks payment failed', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 1,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });

        expect(escrow.releaseHold).toHaveBeenCalledWith({ bidId, paymentIntentId: holdPi, amountCents: 5_000 });
        expect(fallback.fallBackFrom).toHaveBeenCalledWith(fellBackFrom(null));
      });
    });

    describe('when stripe rejects the charge for an idempotency conflict', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockRejectedValue(new StripeIdempotencyConflictError());
      });

      it('writes no terminal state', async () => {
        await usecase.execute(now);

        expect(db.markPaid).not.toHaveBeenCalled();
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });

      it('counts it deferred', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 1,
          actionRequired: 0,
        });
      });

      it('logs the idempotency conflict with the auction and bid at error level', async () => {
        await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('idempotency key was already used'));
        expect(error).toHaveBeenCalledWith(expect.stringContaining('pin bug'));
        expect(error).toHaveBeenCalledWith(expect.stringContaining('auction-1'));
        expect(error).toHaveBeenCalledWith(expect.stringContaining('bid-1'));
      });
    });

    describe('when stripe rejects the charge for a plain bad request', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockRejectedValue(new StripeRejectedError());
      });

      it('does not log the idempotency conflict message', async () => {
        await usecase.execute(now);

        expect(error).not.toHaveBeenCalledWith(expect.stringContaining('idempotency key was already used'));
      });

      it('counts it deferred', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 1,
          actionRequired: 0,
        });
      });
    });
  });

  describe('when the winner has no hold', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null }));
    });

    describe('when the charge succeeds', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      });

      it('skips capture and release', async () => {
        await usecase.execute(now);

        expect(stripe.captureHold).not.toHaveBeenCalled();
        expect(escrow.releaseHold).not.toHaveBeenCalled();
      });

      it('logs the coded fallback line', async () => {
        await usecase.execute(now);

        expect(log).toHaveBeenCalledWith(
          `settlement_hold_fallback_charge auction=${auctionId} bid=${bidId} reason=no_hold`,
        );
      });

      it('counts it paid', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 1,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });
      });

      describe('when marking paid throws', () => {
        beforeEach(() => {
          db.markPaid.mockRejectedValue(new Error('db down'));
        });

        it('counts it deferred, not paid, with no second terminal write', async () => {
          await expect(usecase.execute(now)).resolves.toEqual({
            paid: 0,
            paymentFailed: 0,
            handedOver: 0,
            deferred: 1,
            actionRequired: 0,
          });

          expect(fallback.fallBackFrom).not.toHaveBeenCalled();
        });
      });
    });

    describe('when the card is declined with an intent', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({
          outcome: 'declined',
          paymentIntentId: chargePi,
          reason: 'insufficient_funds',
        });
      });

      it('marks payment failed with the declined intent', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith(
          fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }, true),
        );
      });

      it('logs the decline code as a warning', async () => {
        await usecase.execute(now);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('insufficient_funds'));
      });

      it('counts it failed', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 1,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });
      });

      describe('when marking payment failed throws', () => {
        beforeEach(() => {
          fallback.fallBackFrom.mockRejectedValue(new Error('db down'));
        });

        it('counts it deferred', async () => {
          await expect(usecase.execute(now)).resolves.toEqual({
            paid: 0,
            paymentFailed: 0,
            handedOver: 0,
            deferred: 1,
            actionRequired: 0,
          });
        });
      });

      describe('when another writer settled it first', () => {
        beforeEach(() => {
          fallback.fallBackFrom.mockResolvedValue('lost_race');
        });

        it('counts nothing', async () => {
          await expect(usecase.execute(now)).resolves.toEqual({
            paid: 0,
            paymentFailed: 0,
            handedOver: 0,
            deferred: 0,
            actionRequired: 0,
          });
        });

        it('logs no error', async () => {
          await usecase.execute(now);

          expect(error).not.toHaveBeenCalled();
        });
      });
    });

    describe('when the card is declined without an intent', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({
          outcome: 'declined',
          paymentIntentId: null,
          reason: 'authentication_required',
        });
      });

      it('marks payment failed without an escrow row', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith(fellBackFrom(null, true));
      });
    });

    describe('when the card needs authentication', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'authentication_required', paymentIntentId: chargePi });
        stripe.cancelHold.mockResolvedValue(undefined);
        db.markActionRequired.mockResolvedValue(true);
      });

      it('moves the auction to waiting for the bidder with the window deadline', async () => {
        await usecase.execute(now);

        expect(db.markActionRequired).toHaveBeenCalledWith({
          auctionId,
          paymentIntentId: chargePi,
          deadlineAt: new Date('2026-11-10T06:00:00Z'),
        });
      });

      it('emails the bidder and leaves the intent alone', async () => {
        await usecase.execute(now);

        expect(notifier.notify).toHaveBeenCalledWith(auctionId, bidId, 'action_required');
        expect(stripe.cancelHold).not.toHaveBeenCalled();
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });

      it('persists the deadline before emailing', async () => {
        await usecase.execute(now);

        expect(db.markActionRequired.mock.invocationCallOrder[0]).toBeLessThan(
          notifier.notify.mock.invocationCallOrder[0],
        );
      });

      it('counts it as action required', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 0,
          actionRequired: 1,
        });
      });

      describe('when another writer already moved the auction', () => {
        beforeEach(() => {
          db.markActionRequired.mockResolvedValue(false);
        });

        it('sends nothing and warns', async () => {
          await usecase.execute(now);

          expect(notifier.notify).not.toHaveBeenCalled();
          expect(warn).toHaveBeenCalledWith(expect.stringContaining(`Auction ${auctionId}`));
        });

        it('counts nothing', async () => {
          await expect(usecase.execute(now)).resolves.toEqual(noTotals);
        });
      });

      describe('when markActionRequired throws', () => {
        beforeEach(() => {
          db.markActionRequired.mockRejectedValue(new Error('db down'));
        });

        it('defers the settlement', async () => {
          await expect(usecase.execute(now)).resolves.toMatchObject({ deferred: 1, actionRequired: 0 });
          expect(notifier.notify).not.toHaveBeenCalled();
        });
      });

      describe('when the recovery base url is unset', () => {
        beforeEach(() => {
          config.get.mockReturnValue(undefined);
        });

        it('charges no strike', async () => {
          await usecase.execute(now);

          expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
        });

        it('cancels the intent and fails the payer without waiting', async () => {
          await usecase.execute(now);

          expect(stripe.cancelHold).toHaveBeenCalledWith(chargePi);
          expect(db.markActionRequired).not.toHaveBeenCalled();
          expect(fallback.fallBackFrom).toHaveBeenCalledWith(
            fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }),
          );
        });
      });

      describe('when the race has already started', () => {
        beforeEach(() => {
          db.loadSettlement.mockResolvedValue(settlement({ hold: null, raceDate: new Date('2026-11-09T05:00:00Z') }));
        });

        it('charges no strike', async () => {
          await usecase.execute(now);

          expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
        });

        it('cancels the intent and fails the payer without waiting', async () => {
          await usecase.execute(now);

          expect(stripe.cancelHold).toHaveBeenCalledWith(chargePi);
          expect(db.markActionRequired).not.toHaveBeenCalled();
          expect(fallback.fallBackFrom).toHaveBeenCalledWith(
            fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }),
          );
        });

        describe('when the cancel fails', () => {
          beforeEach(() => {
            stripe.cancelHold.mockRejectedValue(new Error('stripe down'));
          });

          it('defers the settlement', async () => {
            await expect(usecase.execute(now)).resolves.toEqual({
              paid: 0,
              paymentFailed: 0,
              handedOver: 0,
              deferred: 1,
              actionRequired: 0,
            });
          });

          it('keeps the bid and promotes nobody', async () => {
            await usecase.execute(now);

            expect(fallback.fallBackFrom).not.toHaveBeenCalled();
            expect(db.markPaymentFailed).not.toHaveBeenCalled();
          });

          it('logs the failure with auction, bid and intent ids', async () => {
            await usecase.execute(now);

            expect(error).toHaveBeenCalledWith(
              expect.stringContaining(`Auction ${auctionId} bid ${bidId} close charge ${chargePi}`),
            );
          });
        });
      });
    });

    describe('when the payment method is unusable', () => {
      beforeEach(() => {
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'payment_method_unusable', reason: 'resource_missing' });
      });

      it('marks payment failed without an escrow row', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith(fellBackFrom(null, true));
      });
    });

    describe('when the bidder has no saved card', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null }));
      });

      it('charges no strike', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
      });

      it('does not call stripe', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });

      it('marks payment failed', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith(fellBackFrom(null));
      });
    });
  });

  describe('when charging the saved card', () => {
    const pinnedCard = { customerId: stripeCustomerId('cus_1'), paymentMethodId: stripePaymentMethodId('pm_1') };
    const changedCard = { customerId: stripeCustomerId('cus_1'), paymentMethodId: stripePaymentMethodId('pm_2') };

    describe('when the bid is not pinned yet', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null }));
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      });

      it('pins the live card before charging', async () => {
        await usecase.execute(now);

        expect(db.pinCloseChargeCard).toHaveBeenCalledWith(bidId, 'pm_1');
        expect(db.pinCloseChargeCard.mock.invocationCallOrder[0]).toBeLessThan(
          stripe.chargeSavedCard.mock.invocationCallOrder[0],
        );
      });

      it('charges with the pinned id', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).toHaveBeenCalledWith(expect.objectContaining({ paymentMethodId: 'pm_1' }));
      });

      it('logs the pin', async () => {
        await usecase.execute(now);

        expect(log).toHaveBeenCalledWith(expect.stringContaining('pinned close-charge card pm_1'));
      });

      it('counts it paid', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 1,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });
      });
    });

    describe('when the bid is pinned and the saved card changed', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: changedCard, pinnedCard }));
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      });

      it('charges the pinned card and never pins', async () => {
        await usecase.execute(now);

        expect(db.pinCloseChargeCard).not.toHaveBeenCalled();
        expect(stripe.chargeSavedCard).toHaveBeenCalledWith(expect.objectContaining({ paymentMethodId: 'pm_1' }));
        expect(stripe.chargeSavedCard.mock.calls).toHaveLength(1);
      });

      it('warns that the pinned card differs from the current default', async () => {
        await usecase.execute(now);

        expect(warn).toHaveBeenCalledWith(expect.stringContaining('charging pinned card pm_1'));
      });
    });

    describe('when the bid is pinned and the saved card was removed', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null, pinnedCard }));
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      });

      it('still charges the pinned card', async () => {
        await usecase.execute(now);

        expect(db.pinCloseChargeCard).not.toHaveBeenCalled();
        expect(stripe.chargeSavedCard).toHaveBeenCalledWith(expect.objectContaining({ paymentMethodId: 'pm_1' }));
      });

      it('counts it paid', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 1,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });
      });
    });

    describe('when the pin write throws', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null }));
        db.pinCloseChargeCard.mockRejectedValue(new Error('db down'));
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      });

      it('counts it deferred and never charges', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 0,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 1,
          actionRequired: 0,
        });
        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });
    });

    describe('when the pin cas returns a different stored pin', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null }));
        db.pinCloseChargeCard.mockResolvedValue(stripePaymentMethodId('pm_stored'));
        stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      });

      it('charges with the returned pin rather than the input', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).toHaveBeenCalledWith(expect.objectContaining({ paymentMethodId: 'pm_stored' }));
      });
    });

    describe('when the pinned card declines', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: changedCard, pinnedCard }));
        stripe.chargeSavedCard.mockResolvedValue({
          outcome: 'declined',
          paymentIntentId: chargePi,
          reason: 'insufficient_funds',
        });
      });

      it('takes the failure path and never pins', async () => {
        await usecase.execute(now);

        expect(db.pinCloseChargeCard).not.toHaveBeenCalled();
        expect(fallback.fallBackFrom).toHaveBeenCalledWith(
          fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }, true),
        );
      });
    });
  });

  describe('when the bid already has a pinned card', () => {
    const pinnedCard = { customerId: stripeCustomerId('cus_1'), paymentMethodId: stripePaymentMethodId('pm_1') };
    const deferredTotals = { paid: 0, paymentFailed: 0, handedOver: 0, deferred: 1, actionRequired: 0 };

    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null, pinnedCard }));
      stripe.chargeSavedCard.mockResolvedValue({ outcome: 'charged', paymentIntentId: chargePi });
      stripe.cancelHold.mockResolvedValue(undefined);
    });

    it('looks for charges of the bid on the pinned customer', async () => {
      await usecase.execute(now);

      expect(stripe.findCloseCharges).toHaveBeenCalledWith('cus_1', bidId);
    });

    describe('when there is no earlier charge', () => {
      it('charges the pinned card', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).toHaveBeenCalledWith(expect.objectContaining({ paymentMethodId: 'pm_1' }));
      });
    });

    describe('when an earlier charge succeeded', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([earlier('succeeded')]);
      });

      it('marks the auction paid with that intent', async () => {
        await usecase.execute(now);

        expect(db.markPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
      });

      it('does not charge again', async () => {
        await usecase.execute(now);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });
    });

    describe.each([
      ['was partly refunded', earlier('succeeded', { refundedCents: cents(100) })],
      ['was disputed', earlier('succeeded', { disputed: true })],
      ['has another amount', earlier('succeeded', { amountCents: cents(4_000) })],
      ['waits for capture', earlier('requires_capture')],
      ['has an unhandled status', earlier('other')],
    ])('when the earlier charge %s', (_label, found) => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([found]);
      });

      it('defers without charging or settling', async () => {
        await expect(usecase.execute(now)).resolves.toEqual(deferredTotals);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
        expect(stripe.cancelHold).not.toHaveBeenCalled();
        expect(db.markPaid).not.toHaveBeenCalled();
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });

      it('flags it for staff', async () => {
        await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('settlement_earlier_charge_unadoptable'));
      });
    });

    describe('when the earlier charge is processing', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([earlier('processing')]);
      });

      it('defers without charging, canceling or settling', async () => {
        await expect(usecase.execute(now)).resolves.toEqual(deferredTotals);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
        expect(stripe.cancelHold).not.toHaveBeenCalled();
        expect(db.markPaid).not.toHaveBeenCalled();
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });

      it('logs no error', async () => {
        await usecase.execute(now);

        expect(error).not.toHaveBeenCalled();
      });

      it('logs the processing code once', async () => {
        await usecase.execute(now);

        const coded = warn.mock.calls.filter(([message]) =>
          String(message).startsWith(
            `settlement_close_charge_processing: Auction ${auctionId} bid ${bidId} earlier close charge ${chargePi}`,
          ),
        );

        expect(coded).toHaveLength(1);
        expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('found with status processing'));
      });
    });

    describe('when an earlier charge is waiting', () => {
      const created = new Date('2026-11-05T00:00:00Z');
      const waiting = [
        ['processing', earlier('processing', { createdAt: created })],
        ['succeeded and refunded', earlier('succeeded', { createdAt: created, refundedCents: cents(100) })],
        ['succeeded and disputed', earlier('succeeded', { createdAt: created, disputed: true })],
        ['succeeded for another amount', earlier('succeeded', { createdAt: created, amountCents: cents(4_000) })],
        ['waiting for capture', earlier('requires_capture', { createdAt: created })],
      ] as const;

      describe('when the deadline has not passed', () => {
        const recent = new Date('2026-11-08T12:00:00Z');

        describe.each([
          ['processing', earlier('processing', { createdAt: recent })],
          ['unadoptable', earlier('succeeded', { createdAt: recent, refundedCents: cents(100) })],
        ])('when the charge is %s', (_label, found) => {
          beforeEach(() => {
            stripe.findCloseCharges.mockResolvedValue([found]);
          });

          it('defers without falling back', async () => {
            await expect(usecase.execute(now)).resolves.toEqual(deferredTotals);

            expect(fallback.fallBackFrom).not.toHaveBeenCalled();
          });
        });
      });

      describe.each(waiting)('when the deadline has passed and the charge is %s', (_label, found) => {
        beforeEach(() => {
          stripe.findCloseCharges.mockResolvedValue([found]);
        });

        it('charges no strike', async () => {
          await usecase.execute(now);

          expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
        });

        it('falls back once without a failed charge', async () => {
          await usecase.execute(now);

          expect(fallback.fallBackFrom).toHaveBeenCalledTimes(1);
          expect(fallback.fallBackFrom).toHaveBeenCalledWith(fellBackFrom(null));
        });

        it('logs the expiry with the intent and status', async () => {
          await usecase.execute(now);

          const expired = error.mock.calls.filter(([message]) =>
            String(message).startsWith('settlement_earlier_charge_wait_expired:'),
          );

          expect(expired).toHaveLength(1);
          expect(String(expired[0][0])).toContain(chargePi);
          expect(String(expired[0][0])).toContain(found.status);
        });

        it('follows the fallback result', async () => {
          fallback.fallBackFrom.mockResolvedValue('handed_over');

          await expect(usecase.execute(now)).resolves.toEqual({ ...noTotals, handedOver: 1 });
        });

        it('does not charge again', async () => {
          await usecase.execute(now);

          expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
        });
      });

      describe('when the race has started', () => {
        const afterRace = new Date('2026-11-14T16:00:00Z');

        beforeEach(() => {
          stripe.findCloseCharges.mockResolvedValue([
            earlier('processing', { createdAt: new Date('2026-11-13T00:00:00Z') }),
          ]);
          fallback.fallBackFrom.mockResolvedValue('exhausted');
        });

        it('fails the payment when the fallback exhausts', async () => {
          await expect(usecase.execute(afterRace)).resolves.toEqual({ ...noTotals, paymentFailed: 1 });
        });
      });
    });

    describe.each([['requires_payment_method'], ['canceled']] as const)('when the earlier charge is %s', (status) => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([earlier(status)]);
      });

      it('charges no strike', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
      });

      it('fails the payer with that intent without charging again', async () => {
        await usecase.execute(now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith(
          fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }),
        );
        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });
    });

    describe('when the earlier charge needs authentication', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([earlier('requires_action')]);
        db.markActionRequired.mockResolvedValue(true);
      });

      it('waits for the bidder on that intent without charging again', async () => {
        await usecase.execute(now);

        expect(db.markActionRequired).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
        expect(stripe.cancelHold).not.toHaveBeenCalled();
        expect(notifier.notify).toHaveBeenCalledWith(auctionId, bidId, 'action_required');
      });

      describe('when the recovery base url is unset', () => {
        beforeEach(() => {
          config.get.mockReturnValue(undefined);
        });

        it('charges no strike', async () => {
          await usecase.execute(now);

          expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
        });

        it('cancels the intent and fails the payer without waiting', async () => {
          await usecase.execute(now);

          expect(stripe.cancelHold).toHaveBeenCalledWith(chargePi);
          expect(db.markActionRequired).not.toHaveBeenCalled();
          expect(fallback.fallBackFrom).toHaveBeenCalledWith(
            fellBackFrom({ bidId, paymentIntentId: chargePi, amountCents: 5_000 }),
          );
        });
      });

      describe('when the race has already started', () => {
        beforeEach(() => {
          db.loadSettlement.mockResolvedValue(
            settlement({ hold: null, pinnedCard, raceDate: new Date('2026-11-09T05:00:00Z') }),
          );
        });

        it('charges no strike', async () => {
          await usecase.execute(now);

          expect(fallback.fallBackFrom.mock.calls[0][0]).not.toHaveProperty('strikeReason', expect.anything());
        });

        it('cancels the intent', async () => {
          await usecase.execute(now);

          expect(stripe.cancelHold).toHaveBeenCalledWith(chargePi);
          expect(db.markActionRequired).not.toHaveBeenCalled();
        });

        describe('when the cancel fails', () => {
          beforeEach(() => {
            stripe.cancelHold.mockRejectedValue(new Error('stripe down'));
          });

          it('defers the settlement', async () => {
            await expect(usecase.execute(now)).resolves.toEqual(deferredTotals);
          });

          it('keeps the bid and promotes nobody', async () => {
            await usecase.execute(now);

            expect(fallback.fallBackFrom).not.toHaveBeenCalled();
            expect(db.markPaymentFailed).not.toHaveBeenCalled();
          });

          it('logs the failure with auction, bid and intent ids', async () => {
            await usecase.execute(now);

            expect(error).toHaveBeenCalledWith(
              expect.stringContaining(`Auction ${auctionId} bid ${bidId} close charge ${chargePi}`),
            );
          });
        });
      });
    });

    describe('when two unrefunded charges succeeded', () => {
      const secondPi = stripePaymentIntentId('pi_second');

      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([earlier('succeeded'), earlier('succeeded', { id: secondPi })]);
      });

      it('flags the duplicate with the auction, bid and every intent', async () => {
        await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(
          'payment_reconciliation_duplicate_charge: Auction auction-1 bid bid-1 has succeeded close charges pi_charge, pi_second',
        );
      });

      it('still marks the auction paid without charging again', async () => {
        await usecase.execute(now);

        expect(db.markPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
      });
    });

    describe('when only one of two succeeded charges is unrefunded', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([
          earlier('succeeded', { id: stripePaymentIntentId('pi_refunded'), refundedCents: cents(5_000) }),
          earlier('succeeded'),
        ]);
      });

      it('flags no duplicate', async () => {
        await usecase.execute(now);

        expect(error).not.toHaveBeenCalled();
      });
    });

    describe('when a disputed charge is listed before a clean one', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([
          earlier('succeeded', { id: stripePaymentIntentId('pi_disputed'), disputed: true }),
          earlier('succeeded'),
        ]);
      });

      it('marks the auction paid with the clean one', async () => {
        await usecase.execute(now);

        expect(db.markPaid).toHaveBeenCalledWith(expect.objectContaining({ paymentIntentId: chargePi }));
      });
    });

    describe('when the lookup fails', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockRejectedValue(new StripeUnavailableError());
      });

      it('defers without charging or failing the payer', async () => {
        await expect(usecase.execute(now)).resolves.toEqual(deferredTotals);

        expect(stripe.chargeSavedCard).not.toHaveBeenCalled();
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });
    });
  });

  describe('when a fresh charge is still processing', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null }));
      stripe.chargeSavedCard.mockResolvedValue({ outcome: 'processing', paymentIntentId: chargePi });
    });

    describe('when it is the first attempt', () => {
      it('does not look for an earlier charge', async () => {
        await usecase.execute(now);

        expect(stripe.findCloseCharges).not.toHaveBeenCalled();
      });
    });

    it('logs the processing code', async () => {
      await usecase.execute(now);

      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(
          new RegExp(`^settlement_close_charge_processing: Auction ${auctionId} bid ${bidId} close charge ${chargePi}`),
        ),
      );
    });

    it('defers without canceling, settling or failing the payer', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 0,
        paymentFailed: 0,
        handedOver: 0,
        deferred: 1,
        actionRequired: 0,
      });

      expect(stripe.cancelHold).not.toHaveBeenCalled();
      expect(db.markPaid).not.toHaveBeenCalled();
      expect(fallback.fallBackFrom).not.toHaveBeenCalled();
    });
  });

  describe('when a lost bid still holds an authorization', () => {
    const staleHold = {
      bidId: toBidId('bid-2'),
      paymentIntentId: stripePaymentIntentId('pi_lost'),
      amountCents: cents(4_000),
    };

    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ staleHolds: [staleHold] }));
      stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
    });

    it('releases it', async () => {
      await usecase.execute(now);

      expect(escrow.releaseHold).toHaveBeenCalledWith(staleHold);
    });

    it('releases it before capturing the winner', async () => {
      await usecase.execute(now);

      expect(escrow.releaseHold.mock.invocationCallOrder[0]).toBeLessThan(
        stripe.captureHold.mock.invocationCallOrder[0],
      );
    });

    describe('when the release fails', () => {
      beforeEach(() => {
        escrow.releaseHold.mockRejectedValue(new StripeUnavailableError());
      });

      it('still settles the winner', async () => {
        await expect(usecase.execute(now)).resolves.toEqual({
          paid: 1,
          paymentFailed: 0,
          handedOver: 0,
          deferred: 0,
          actionRequired: 0,
        });
      });

      it('logs the stale intent at error level', async () => {
        await usecase.execute(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('pi_lost'));
      });
    });
  });

  describe('when the charge is declined and the fallback hands over', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null }));
      fallback.fallBackFrom.mockResolvedValue('handed_over');
    });

    it('delegates with the failed bid', async () => {
      await usecase.execute(now);

      expect(fallback.fallBackFrom).toHaveBeenCalledWith(fellBackFrom(null));
    });

    it('counts it handed over only', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 0,
        paymentFailed: 0,
        handedOver: 1,
        deferred: 0,
        actionRequired: 0,
      });
    });
  });

  describe('when the charge is declined and the fallback defers', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null }));
      fallback.fallBackFrom.mockResolvedValue('deferred');
    });

    it('counts it deferred only', async () => {
      await expect(usecase.execute(now)).resolves.toEqual({
        paid: 0,
        paymentFailed: 0,
        handedOver: 0,
        deferred: 1,
        actionRequired: 0,
      });
    });
  });

  describe('when no bid won', () => {
    beforeEach(() => {
      db.loadSettlement.mockResolvedValue(settlement({ winner: null, card: null, hold: null }));
    });

    it('marks payment failed without an escrow row', async () => {
      await usecase.execute(now);

      expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedBidId: null, failedCharge: null });
    });

    it('logs the anomaly at error level', async () => {
      await usecase.execute(now);

      expect(error).toHaveBeenCalledWith(expect.stringContaining('no winning bid'));
    });

    describe('when lost bids still hold authorizations', () => {
      const staleHold = {
        bidId: toBidId('bid-2'),
        paymentIntentId: stripePaymentIntentId('pi_lost'),
        amountCents: cents(4_000),
      };

      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(
          settlement({ winner: null, card: null, hold: null, staleHolds: [staleHold] }),
        );
      });

      it('releases them and marks payment failed', async () => {
        await usecase.execute(now);

        expect(escrow.releaseHold).toHaveBeenCalledWith(staleHold);
        expect(db.markPaymentFailed).toHaveBeenCalledWith({ auctionId, failedBidId: null, failedCharge: null });
      });
    });
  });

  describe('notifications', () => {
    describe('when the payment is captured and the outcome commits', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement());
        stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
      });

      it('notifies paid once', async () => {
        await usecase.execute(now);

        expect(notifier.notify).toHaveBeenCalledTimes(1);
        expect(notifier.notify).toHaveBeenCalledWith(auctionId, bidId, 'paid');
      });

      it('notifies after the outcome is committed', async () => {
        await usecase.execute(now);

        expect(db.markPaid.mock.invocationCallOrder[0]).toBeLessThan(notifier.notify.mock.invocationCallOrder[0]);
      });
    });

    describe('when the payment is captured but another writer already settled', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement());
        stripe.captureHold.mockResolvedValue({ outcome: 'captured' });
        db.markPaid.mockResolvedValue(false);
      });

      it('does not notify', async () => {
        await usecase.execute(now);

        expect(notifier.notify).not.toHaveBeenCalled();
      });
    });

    describe('when the payment fails', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement({ hold: null, card: null }));
      });

      it('leaves failure notices to the fallback', async () => {
        await usecase.execute(now);

        expect(notifier.notify).not.toHaveBeenCalled();
      });
    });

    describe('when settlement defers on a transient error', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement());
        stripe.captureHold.mockRejectedValue(new StripeUnavailableError());
      });

      it('does not notify', async () => {
        await usecase.execute(now);

        expect(notifier.notify).not.toHaveBeenCalled();
      });
    });
  });
});
