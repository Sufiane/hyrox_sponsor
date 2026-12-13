import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { ConflictError, NotFoundError } from '../../../common/domain-error';
import { auctionId as toAuctionId, bidderId, bidId as toBidId, staffId as toStaffId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripeCustomerId, stripePaymentIntentId, stripePaymentMethodId } from '../../../common/stripe-ids';
import { StripeGateway, type IntentSnapshot, type IntentStatus } from '../../../stripe/stripe-gateway';
import { RunnerUpFallback, type FallbackResult } from '../settle-auctions/runner-up-fallback';
import {
  SettleAuctionsUsecaseDb,
  type LeaseState,
  type Settlement,
} from '../settle-auctions/settle-auctions.usecase.db';
import { ResolveStuckSettlementUsecase } from './resolve-stuck-settlement.usecase';

const now = new Date('2026-11-09T06:00:00Z');
const raceDate = new Date('2026-11-14T15:00:00Z');
const auctionId = toAuctionId('auction-1');
const staffId = toStaffId('staff-1');
const bidId = toBidId('bid-1');
const chargePi = stripePaymentIntentId('pi_charge');
const winner = { bidId, bidderId: bidderId('bidder-1'), amountCents: cents(5_000) };
const card = { customerId: stripeCustomerId('cus_1'), paymentMethodId: stripePaymentMethodId('pm_1') };

function settlement(overrides: Partial<Settlement> = {}): Settlement {
  return {
    auctionId,
    raceDate,
    attempt: 1,
    winner,
    card,
    pinnedCard: card,
    hold: null,
    staleHolds: [],
    ...overrides,
  };
}

function charge(status: IntentStatus, overrides: Partial<IntentSnapshot> = {}): IntentSnapshot {
  return {
    id: chargePi,
    status,
    amountCents: cents(5_000),
    refundedCents: cents(0),
    disputed: false,
    createdAt: new Date('2026-11-05T00:00:00.000Z'),
    origin: { kind: 'unknown' },
    ...overrides,
  };
}

function leaseState(overrides: Partial<LeaseState> = {}): LeaseState {
  return { status: 'CLOSED', outcome: 'PAYMENT_PENDING', settlementClaimedAt: null, ...overrides };
}

describe('ResolveStuckSettlementUsecase', () => {
  let db: DeepMockProxy<SettleAuctionsUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let fallback: DeepMockProxy<RunnerUpFallback>;
  let usecase: ResolveStuckSettlementUsecase;
  let warn: MockInstance;

  beforeEach(async () => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<SettleAuctionsUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    fallback = mockDeep<RunnerUpFallback>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ResolveStuckSettlementUsecase,
        { provide: SettleAuctionsUsecaseDb, useValue: db },
        { provide: StripeGateway, useValue: stripe },
        { provide: RunnerUpFallback, useValue: fallback },
      ],
    }).compile();
    usecase = moduleRef.get(ResolveStuckSettlementUsecase);
    db.findLeaseState.mockResolvedValue(leaseState());
    db.claim.mockResolvedValue(true);
    db.loadSettlement.mockResolvedValue(settlement());
    db.releaseLease.mockResolvedValue(undefined);
    stripe.findCloseCharges.mockResolvedValue([charge('succeeded', { refundedCents: cents(5_000) })]);
    fallback.fallBackFrom.mockResolvedValue('handed_over');
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('fail', () => {
    describe('when the auction does not exist', () => {
      beforeEach(() => {
        db.findLeaseState.mockResolvedValue(null);
      });

      it('rejects with auction_not_found', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(new NotFoundError('auction_not_found'));
      });

      it('takes no lease', async () => {
        await usecase.fail(auctionId, staffId, now).catch(() => undefined);

        expect(db.claim).not.toHaveBeenCalled();
      });
    });

    describe.each([
      ['is not closed', { status: 'OPEN' as const }],
      ['is not awaiting payment', { outcome: 'AWAITING_PROOF' as const }],
    ])('when the auction %s', (_label, overrides) => {
      beforeEach(() => {
        db.findLeaseState.mockResolvedValue(leaseState(overrides));
      });

      it('rejects with settlement_not_waiting', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(
          new ConflictError('settlement_not_waiting'),
        );
      });
    });

    describe('when the lease is stale', () => {
      beforeEach(() => {
        db.findLeaseState.mockResolvedValue(leaseState({ settlementClaimedAt: new Date('2026-11-09T05:50:00Z') }));
      });

      it('claims it with the lease cutoff', async () => {
        await usecase.fail(auctionId, staffId, now);

        expect(db.claim).toHaveBeenCalledWith(auctionId, now, new Date('2026-11-09T05:55:00Z'));
      });
    });

    describe('when the lease is held by another writer', () => {
      beforeEach(() => {
        db.claim.mockResolvedValue(false);
      });

      it('rejects with settlement_busy', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(new ConflictError('settlement_busy'));
      });
    });

    describe('when the settlement vanishes after the claim', () => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(null);
      });

      it('releases the lease and rejects with auction_not_found', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(new NotFoundError('auction_not_found'));
        expect(db.releaseLease).toHaveBeenCalledWith(auctionId);
      });
    });

    describe.each([
      ['there is no winner', { winner: null }],
      ['there is no pinned card', { pinnedCard: null }],
    ])('when %s', (_label, overrides) => {
      beforeEach(() => {
        db.loadSettlement.mockResolvedValue(settlement(overrides));
      });

      it('releases the lease and rejects with no_earlier_charge', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(new ConflictError('no_earlier_charge'));
        expect(db.releaseLease).toHaveBeenCalledWith(auctionId);
      });

      it('does not ask Stripe', async () => {
        await usecase.fail(auctionId, staffId, now).catch(() => undefined);

        expect(stripe.findCloseCharges).not.toHaveBeenCalled();
      });
    });

    describe('when Stripe finds no earlier charge', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([]);
      });

      it('releases the lease and rejects with no_earlier_charge', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(new ConflictError('no_earlier_charge'));
        expect(db.releaseLease).toHaveBeenCalledWith(auctionId);
      });
    });

    describe('when the Stripe lookup fails', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockRejectedValue(new Error('stripe_down'));
      });

      it('releases the lease and rethrows', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toThrow('stripe_down');
        expect(db.releaseLease).toHaveBeenCalledWith(auctionId);
      });
    });

    describe('when the charge is still processing', () => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([charge('processing')]);
      });

      it('releases the lease and rejects with charge_still_processing', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(
          new ConflictError('charge_still_processing'),
        );
        expect(db.releaseLease).toHaveBeenCalledWith(auctionId);
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });
    });

    describe.each([
      ['is adoptable', charge('succeeded')],
      ['needs authentication', charge('requires_action')],
      ['was declined', charge('requires_payment_method')],
    ])('when the charge %s', (_label, found) => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([found]);
      });

      it('releases the lease and rejects with charge_not_failable', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(new ConflictError('charge_not_failable'));
        expect(db.releaseLease).toHaveBeenCalledWith(auctionId);
        expect(fallback.fallBackFrom).not.toHaveBeenCalled();
      });
    });

    describe.each([
      ['was refunded', charge('succeeded', { refundedCents: cents(5_000) })],
      ['was disputed', charge('succeeded', { disputed: true })],
      ['has another amount', charge('succeeded', { amountCents: cents(4_000) })],
      ['is only authorized', charge('requires_capture')],
    ])('when the charge %s', (_label, found) => {
      beforeEach(() => {
        stripe.findCloseCharges.mockResolvedValue([found]);
      });

      it('falls back from the winner without a failed charge', async () => {
        await usecase.fail(auctionId, staffId, now);

        expect(fallback.fallBackFrom).toHaveBeenCalledWith({
          settlement: expect.objectContaining({ auctionId }),
          failedBid: winner,
          failedCharge: null,
        });
      });

      it('logs the staff action', async () => {
        await usecase.fail(auctionId, staffId, now);

        expect(warn).toHaveBeenCalledWith(
          `settlement_staff_action action=fail auction=${auctionId} staff=${staffId} intent=${chargePi}`,
        );
      });

      it('keeps the lease for the fallback to clear', async () => {
        await usecase.fail(auctionId, staffId, now);

        expect(db.releaseLease).not.toHaveBeenCalled();
      });
    });

    describe.each<[FallbackResult]>([['handed_over'], ['exhausted']])('when the fallback is %s', (result) => {
      beforeEach(() => {
        fallback.fallBackFrom.mockResolvedValue(result);
      });

      it('resolves', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).resolves.toBeUndefined();
      });
    });

    describe('when the fallback loses the race', () => {
      beforeEach(() => {
        fallback.fallBackFrom.mockResolvedValue('lost_race');
      });

      it('rejects with settlement_not_waiting', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toEqual(
          new ConflictError('settlement_not_waiting'),
        );
      });
    });

    describe('when the fallback throws', () => {
      beforeEach(() => {
        fallback.fallBackFrom.mockRejectedValue(new Error('fallback_down'));
      });

      it('releases the lease and rethrows', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).rejects.toThrow('fallback_down');
        expect(db.releaseLease).toHaveBeenCalledWith(auctionId);
      });
    });

    describe('when the fallback defers', () => {
      beforeEach(() => {
        fallback.fallBackFrom.mockResolvedValue('deferred');
      });

      it('resolves and warns', async () => {
        await expect(usecase.fail(auctionId, staffId, now)).resolves.toBeUndefined();
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('deferred'));
      });
    });
  });
});
