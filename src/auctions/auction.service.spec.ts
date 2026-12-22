import { Logger, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { AuctionService } from './auction.service';
import { AuctionDb } from './auction.db';
import type { AuctionId } from '../common/ids';
import { stripePaymentIntentId } from '../common/stripe-ids';
import { CloseAuctionsUsecase } from './usecases/close-auctions/close-auctions.usecase';
import { MaterializeAuctionsUsecase } from './usecases/materialize-auctions/materialize-auctions.usecase';
import { NotifyBlockedPayoutsUsecase } from './usecases/notify-blocked-payouts/notify-blocked-payouts.usecase';
import { NotifyHeldAuctionsUsecase } from './usecases/notify-held-auctions/notify-held-auctions.usecase';
import { NotifyPreOpenPayoutsUsecase } from './usecases/notify-pre-open-payouts/notify-pre-open-payouts.usecase';
import { OpenAuctionsUsecase } from './usecases/open-auctions/open-auctions.usecase';
import { ExpireProofsUsecase } from './usecases/expire-proofs/expire-proofs.usecase';
import { PayoutAuctionsUsecase } from './usecases/payout-auctions/payout-auctions.usecase';
import { ReconcilePaymentsUsecase } from './usecases/reconcile-payments/reconcile-payments.usecase';
import { ResolvePaymentActionsUsecase } from './usecases/resolve-payment-actions/resolve-payment-actions.usecase';
import { OpenPaymentRecoveryUsecase } from './usecases/open-payment-recovery/open-payment-recovery.usecase';
import { SettleAuctionsUsecase } from './usecases/settle-auctions/settle-auctions.usecase';

describe('AuctionService', () => {
  let db: DeepMockProxy<AuctionDb>;
  let materialize: DeepMockProxy<MaterializeAuctionsUsecase>;
  let open: DeepMockProxy<OpenAuctionsUsecase>;
  let notifyHeld: DeepMockProxy<NotifyHeldAuctionsUsecase>;
  let notifyPreOpen: DeepMockProxy<NotifyPreOpenPayoutsUsecase>;
  let notifyBlocked: DeepMockProxy<NotifyBlockedPayoutsUsecase>;
  let close: DeepMockProxy<CloseAuctionsUsecase>;
  let settle: DeepMockProxy<SettleAuctionsUsecase>;
  let resolve: DeepMockProxy<ResolvePaymentActionsUsecase>;
  let payout: DeepMockProxy<PayoutAuctionsUsecase>;
  let expire: DeepMockProxy<ExpireProofsUsecase>;
  let reconcile: DeepMockProxy<ReconcilePaymentsUsecase>;
  let openRecovery: DeepMockProxy<OpenPaymentRecoveryUsecase>;
  let service: AuctionService;

  beforeEach(async () => {
    db = mockDeep<AuctionDb>();
    materialize = mockDeep<MaterializeAuctionsUsecase>();
    open = mockDeep<OpenAuctionsUsecase>();
    notifyHeld = mockDeep<NotifyHeldAuctionsUsecase>();
    notifyPreOpen = mockDeep<NotifyPreOpenPayoutsUsecase>();
    notifyBlocked = mockDeep<NotifyBlockedPayoutsUsecase>();
    close = mockDeep<CloseAuctionsUsecase>();
    settle = mockDeep<SettleAuctionsUsecase>();
    resolve = mockDeep<ResolvePaymentActionsUsecase>();
    payout = mockDeep<PayoutAuctionsUsecase>();
    expire = mockDeep<ExpireProofsUsecase>();
    reconcile = mockDeep<ReconcilePaymentsUsecase>();
    openRecovery = mockDeep<OpenPaymentRecoveryUsecase>();
    const moduleRef = await Test.createTestingModule({
      providers: [
        AuctionService,
        { provide: AuctionDb, useValue: db },
        { provide: MaterializeAuctionsUsecase, useValue: materialize },
        { provide: OpenAuctionsUsecase, useValue: open },
        { provide: NotifyHeldAuctionsUsecase, useValue: notifyHeld },
        { provide: NotifyPreOpenPayoutsUsecase, useValue: notifyPreOpen },
        { provide: NotifyBlockedPayoutsUsecase, useValue: notifyBlocked },
        { provide: CloseAuctionsUsecase, useValue: close },
        { provide: SettleAuctionsUsecase, useValue: settle },
        { provide: ResolvePaymentActionsUsecase, useValue: resolve },
        { provide: PayoutAuctionsUsecase, useValue: payout },
        { provide: ExpireProofsUsecase, useValue: expire },
        { provide: ReconcilePaymentsUsecase, useValue: reconcile },
        { provide: OpenPaymentRecoveryUsecase, useValue: openRecovery },
      ],
    }).compile();
    service = moduleRef.get(AuctionService);
  });

  describe('openPaymentRecovery', () => {
    it('delegates to the usecase', async () => {
      const now = new Date('2026-12-12T12:00:00Z');
      const session = { zone: 'LEFT_PEC' };

      openRecovery.execute.mockResolvedValue(session as never);

      await expect(service.openPaymentRecovery('a.b.c', now)).resolves.toBe(session);
      expect(openRecovery.execute).toHaveBeenCalledWith('a.b.c', now);
    });
  });

  describe('getById', () => {
    describe('when the auction exists', () => {
      const auction = { id: 'auction-1', zone: 'LEFT_PEC' };

      beforeEach(() => {
        db.findById.mockResolvedValue(auction as never);
      });

      it('returns the auction', async () => {
        const result = await service.getById('auction-1' as AuctionId);

        expect(result).toEqual(auction);
      });
    });

    describe('when the auction does not exist', () => {
      let warn: MockInstance;

      beforeEach(() => {
        db.findById.mockResolvedValue(null);
        warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      });

      afterEach(() => {
        warn.mockRestore();
      });

      it('throws NotFoundException', async () => {
        await expect(service.getById('missing' as AuctionId)).rejects.toThrow(NotFoundException);
      });

      it('throws the auction_not_found code', async () => {
        await expect(service.getById('missing' as AuctionId)).rejects.toThrow('auction_not_found');
      });

      it('logs the missing id', async () => {
        await service.getById('missing' as AuctionId).catch(() => undefined);

        expect(warn).toHaveBeenCalledWith('Auction missing not found');
      });
    });
  });

  describe('runLifecycleTick', () => {
    const now = new Date('2026-11-05T12:00:00Z');
    let error: MockInstance;

    beforeEach(() => {
      error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      materialize.execute.mockResolvedValue(9);
      open.execute.mockResolvedValue(9);
      notifyHeld.execute.mockResolvedValue(5);
      notifyPreOpen.execute.mockResolvedValue(4);
      notifyBlocked.execute.mockResolvedValue(2);
      close.execute.mockResolvedValue({ won: 1, noSale: 2 });
      settle.execute.mockResolvedValue({ paid: 1, paymentFailed: 1, handedOver: 2, deferred: 1, actionRequired: 3 });
      resolve.execute.mockResolvedValue({ recovered: 4, expired: 5, handedOver: 1, deferred: 6 });
      payout.execute.mockResolvedValue({ paidOut: 7, deferred: 8 });
      expire.execute.mockResolvedValue({ remindersSent: 2, forfeited: 3, deferred: 4 });
    });

    afterEach(() => {
      error.mockRestore();
    });

    describe('when all phases succeed', () => {
      it('aggregates the counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toEqual({
          materialized: 9,
          opened: 9,
          preOpenNudged: 4,
          heldNotified: 5,
          closedWithWinner: 1,
          closedNoSale: 2,
          paid: 1,
          paymentFailed: 1,
          handedOver: 3,
          settlementDeferred: 1,
          actionRequired: 3,
          recovered: 4,
          actionExpired: 5,
          recoveryDeferred: 6,
          paidOut: 7,
          payoutDeferred: 8,
          remindersSent: 2,
          forfeited: 3,
          expiryDeferred: 4,
          payoutRemindersSent: 2,
        });
      });

      it('passes the same now to each phase', async () => {
        await service.runLifecycleTick(now);

        expect(materialize.execute).toHaveBeenCalledWith(now);
        expect(open.execute).toHaveBeenCalledWith(now);
        expect(notifyPreOpen.execute).toHaveBeenCalledWith(now);
        expect(notifyHeld.execute).toHaveBeenCalledWith(now);
        expect(close.execute).toHaveBeenCalledWith(now);
        expect(settle.execute).toHaveBeenCalledWith(now);
        expect(resolve.execute).toHaveBeenCalledWith(now);
        expect(payout.execute).toHaveBeenCalledWith(now);
        expect(expire.execute).toHaveBeenCalledWith(now);
        expect(notifyBlocked.execute).toHaveBeenCalledWith(now);
      });

      it('runs settle after close', async () => {
        await service.runLifecycleTick(now);

        expect(close.execute.mock.invocationCallOrder[0]).toBeLessThan(settle.execute.mock.invocationCallOrder[0]);
      });

      it('runs materialize before open', async () => {
        await service.runLifecycleTick(now);

        expect(materialize.execute.mock.invocationCallOrder[0]).toBeLessThan(open.execute.mock.invocationCallOrder[0]);
      });

      it('runs the pre-open nudge after materialize and before open', async () => {
        await service.runLifecycleTick(now);

        expect(materialize.execute.mock.invocationCallOrder[0]).toBeLessThan(
          notifyPreOpen.execute.mock.invocationCallOrder[0],
        );
        expect(notifyPreOpen.execute.mock.invocationCallOrder[0]).toBeLessThan(
          open.execute.mock.invocationCallOrder[0],
        );
      });

      it('runs the held notification after open', async () => {
        await service.runLifecycleTick(now);

        expect(open.execute.mock.invocationCallOrder[0]).toBeLessThan(notifyHeld.execute.mock.invocationCallOrder[0]);
      });

      it('runs the payout reminders after the payout phase', async () => {
        await service.runLifecycleTick(now);

        expect(payout.execute.mock.invocationCallOrder[0]).toBeLessThan(
          notifyBlocked.execute.mock.invocationCallOrder[0],
        );
      });

      it('starts close without waiting for materialize', async () => {
        materialize.execute.mockReturnValue(new Promise(() => undefined));

        void service.runLifecycleTick(now);
        await Promise.resolve();

        expect(close.execute).toHaveBeenCalledWith(now);
      });
    });

    describe('when the pre-open nudge phase rejects', () => {
      beforeEach(() => {
        notifyPreOpen.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero nudged and still opens', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ preOpenNudged: 0, opened: 9, heldNotified: 5 });
      });

      it('logs the failed phase', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith('Auction notify_pre_open phase failed: boom');
      });
    });

    describe('when the held notification phase rejects', () => {
      beforeEach(() => {
        notifyHeld.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero notified and keeps the other counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ heldNotified: 0, opened: 9, paid: 1 });
      });

      it('logs the failed phase', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith('Auction notify_held phase failed: boom');
      });
    });

    describe('when the payout reminder phase rejects', () => {
      beforeEach(() => {
        notifyBlocked.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero reminders and keeps the other counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ payoutRemindersSent: 0, paidOut: 7, paid: 1 });
      });

      it('logs the failed phase', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith('Auction notify_blocked_payouts phase failed: boom');
      });
    });

    describe('when the resolve phase rejects', () => {
      beforeEach(() => {
        resolve.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero resolutions and keeps the other counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({
          closedWithWinner: 1,
          paid: 1,
          handedOver: 2,
          recovered: 0,
          actionExpired: 0,
          recoveryDeferred: 0,
        });
      });

      it('logs the failure', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('boom'));
      });
    });

    describe('when the materialize phase rejects', () => {
      beforeEach(() => {
        materialize.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero materialized and still runs the other phases', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ materialized: 0, opened: 9, closedWithWinner: 1, closedNoSale: 2 });
      });

      it('logs the failure', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('boom'));
      });
    });

    describe('when the open phase rejects', () => {
      beforeEach(() => {
        open.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero opened and still runs close', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ materialized: 9, opened: 0, closedWithWinner: 1, closedNoSale: 2 });
      });
    });

    describe('when the close phase rejects', () => {
      beforeEach(() => {
        close.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero closed', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ materialized: 9, opened: 9, closedWithWinner: 0, closedNoSale: 0 });
      });

      it('still settles', async () => {
        await service.runLifecycleTick(now);

        expect(settle.execute).toHaveBeenCalledWith(now);
      });
    });

    describe('when the payout phase rejects', () => {
      beforeEach(() => {
        payout.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero payouts and keeps the other counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ paidOut: 0, payoutDeferred: 0, paid: 1, recovered: 4 });
      });

      it('logs the failure', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('payout'));
      });
    });

    describe('when the expiry phase rejects', () => {
      beforeEach(() => {
        expire.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero expiry counts and keeps the other counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({ remindersSent: 0, forfeited: 0, expiryDeferred: 0, paid: 1, recovered: 4 });
      });

      it('logs the failure', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('expiry'));
      });
    });

    describe('when the settle phase rejects', () => {
      beforeEach(() => {
        settle.execute.mockRejectedValue(new Error('boom'));
      });

      it('reports zero settlements and keeps the close and resolver counts', async () => {
        const result = await service.runLifecycleTick(now);

        expect(result).toMatchObject({
          closedWithWinner: 1,
          paid: 0,
          paymentFailed: 0,
          handedOver: 1,
          settlementDeferred: 0,
          actionRequired: 0,
        });
      });

      it('logs the failure', async () => {
        await service.runLifecycleTick(now);

        expect(error).toHaveBeenCalledWith(expect.stringContaining('settle'));
      });
    });
  });

  describe('runPaymentReconciliation', () => {
    it('delegates to the usecase', async () => {
      const totals = { scanned: 2, canceled: 1, released: 0, voided: 0, flagged: 0, failed: 0 };
      reconcile.execute.mockResolvedValue(totals);
      const at = new Date('2026-11-09T06:00:00Z');

      await expect(service.runPaymentReconciliation(at)).resolves.toBe(totals);
      expect(reconcile.execute).toHaveBeenCalledWith(at);
    });
  });

  describe('reconcilePaymentIntent', () => {
    it('delegates to the usecase', async () => {
      const paymentIntentId = stripePaymentIntentId('pi_1');
      reconcile.executeFor.mockResolvedValue('voided');

      await expect(service.reconcilePaymentIntent(paymentIntentId)).resolves.toBe('voided');
      expect(reconcile.executeFor).toHaveBeenCalledWith(paymentIntentId);
    });
  });
});
