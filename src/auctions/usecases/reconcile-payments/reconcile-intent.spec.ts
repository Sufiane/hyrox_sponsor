import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId, bidderId, bidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { StripeUnavailableError } from '../../../common/stripe-errors';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import type { IntentOrigin, IntentSnapshot, IntentStatus, StripeGateway } from '../../../stripe/stripe-gateway';
import { IntentReconciler } from './reconcile-intent';
import type { BidFacts, IntentLedger, ReconcilePaymentsUsecaseDb } from './reconcile-payments.usecase.db';

const id = stripePaymentIntentId('pi_1');
const hold: IntentOrigin = { kind: 'bid_hold', auctionId: auctionId('auction-1'), bidderId: bidderId('bidder-1') };
const charge: IntentOrigin = {
  kind: 'close_charge',
  auctionId: auctionId('auction-1'),
  bidId: bidId('bid-1'),
  bidderId: bidderId('bidder-1'),
};
const release = { bidId: bidId('bid-1'), paymentIntentId: id, amountCents: cents(5_000) };

function intent(status: IntentStatus, origin: IntentOrigin = hold): IntentSnapshot {
  return {
    id,
    status,
    amountCents: cents(5_000),
    refundedCents: cents(0),
    disputed: false,
    dispute: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    origin,
  };
}

function ledger(overrides: Partial<IntentLedger> = {}): IntentLedger {
  return {
    bidId: bidId('bid-1'),
    bidStatus: 'OUTBID',
    auctionOutcome: 'OTHER',
    capturedIntentId: null,
    types: ['AUTHORIZED'],
    authorizedCents: cents(5_000),
    ...overrides,
  };
}

function bidFacts(overrides: Partial<BidFacts> = {}): BidFacts {
  return {
    bidId: bidId('bid-1'),
    bidStatus: 'WON',
    auctionOutcome: 'OTHER',
    capturedIntentId: null,
    ...overrides,
  };
}

describe('IntentReconciler', () => {
  let db: DeepMockProxy<ReconcilePaymentsUsecaseDb>;
  let stripe: DeepMockProxy<StripeGateway>;
  let escrow: DeepMockProxy<EscrowTransactionService>;
  let reconciler: IntentReconciler;
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  let log: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    db = mockDeep<ReconcilePaymentsUsecaseDb>();
    stripe = mockDeep<StripeGateway>();
    escrow = mockDeep<EscrowTransactionService>();
    reconciler = new IntentReconciler(db, stripe, escrow);
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    db.findByIntent.mockResolvedValue(null);
    db.findBid.mockResolvedValue(null);
    db.originExists.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when a hold has no row', () => {
    beforeEach(() => {
      db.originExists.mockResolvedValue(true);
    });

    it('looks up the origin and cancels the intent', async () => {
      await expect(reconciler.reconcile(intent('requires_capture'))).resolves.toBe('canceled');
      expect(db.originExists).toHaveBeenCalledWith('auction-1', 'bidder-1');
      expect(stripe.cancelHold).toHaveBeenCalledWith('pi_1');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
    });

    describe('when the cancel fails', () => {
      beforeEach(() => {
        stripe.cancelHold.mockRejectedValue(new StripeUnavailableError());
      });

      it('propagates the error without logging a cancel', async () => {
        await expect(reconciler.reconcile(intent('requires_capture'))).rejects.toBeInstanceOf(StripeUnavailableError);
        expect(warn).not.toHaveBeenCalled();
      });
    });
  });

  describe('when a hold has no row and is not ours', () => {
    it('flags it at warn without touching stripe', async () => {
      await expect(reconciler.reconcile(intent('requires_capture'))).resolves.toBe('flagged');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('payment_reconciliation_unknown_hold'));
      expect(stripe.cancelHold).not.toHaveBeenCalled();
    });
  });

  describe('when the hold is superseded', () => {
    beforeEach(() => {
      db.findByIntent.mockResolvedValue(ledger({ bidStatus: 'OUTBID' }));
    });

    it('releases it through escrow', async () => {
      await expect(reconciler.reconcile(intent('requires_capture'))).resolves.toBe('released');
      expect(escrow.releaseHold).toHaveBeenCalledWith(release);
      expect(db.originExists).not.toHaveBeenCalled();
    });
  });

  describe('when the hold already lapsed', () => {
    beforeEach(() => {
      db.findByIntent.mockResolvedValue(ledger());
    });

    it('records it voided', async () => {
      await expect(reconciler.reconcile(intent('canceled'))).resolves.toBe('voided');
      expect(escrow.recordLapsedHold).toHaveBeenCalledWith(release);
      expect(stripe.cancelHold).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalled();
    });
  });

  describe('when a stray charge is found', () => {
    beforeEach(() => {
      db.findByIntent.mockResolvedValue(ledger({ bidStatus: 'PAYMENT_FAILED', auctionOutcome: 'OTHER' }));
    });

    it('logs it at error and changes nothing', async () => {
      await expect(reconciler.reconcile(intent('succeeded', charge))).resolves.toBe('flagged');
      expect(error).toHaveBeenCalledWith(expect.stringContaining('payment_reconciliation_stray_charge'));
      expect(stripe.cancelHold).not.toHaveBeenCalled();
      expect(escrow.releaseHold).not.toHaveBeenCalled();
      expect(escrow.recordLapsedHold).not.toHaveBeenCalled();
    });
  });

  describe('when the charge is unknown', () => {
    it('logs it at warn', async () => {
      await expect(reconciler.reconcile(intent('succeeded', charge))).resolves.toBe('flagged');
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('payment_reconciliation_unknown_charge'));
      expect(error).not.toHaveBeenCalled();
    });
  });

  describe('when a close charge has no row', () => {
    beforeEach(() => {
      db.findBid.mockResolvedValue(bidFacts());
    });

    it('loads the bid from the metadata bid id', async () => {
      await expect(reconciler.reconcile(intent('succeeded', charge))).resolves.toBe('flagged');
      expect(db.findBid).toHaveBeenCalledWith('bid-1');
      expect(db.originExists).not.toHaveBeenCalled();
      expect(error).toHaveBeenCalledWith(expect.stringContaining('payment_reconciliation_stray_charge'));
    });
  });

  describe('when the status needs no decision', () => {
    it('makes no db call', async () => {
      await expect(reconciler.reconcile(intent('requires_action'))).resolves.toBe('none');
      expect(db.findByIntent).not.toHaveBeenCalled();
    });
  });

  describe('when nothing needs doing', () => {
    beforeEach(() => {
      db.findByIntent.mockResolvedValue(ledger({ bidStatus: 'LEADING' }));
    });

    it('returns none and logs nothing', async () => {
      await expect(reconciler.reconcile(intent('requires_capture'))).resolves.toBe('none');
      expect(warn).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
    });
  });
});
