import { Logger } from '@nestjs/common';
import { mock, type MockProxy } from 'vitest-mock-extended';
import type { AlertRouterService } from '../alerting/alert-router.service';
import { auctionId } from '../common/ids';
import { cents } from '../common/money';
import { StripeUnavailableError } from '../common/stripe-errors';
import { stripeConnectAccountId, stripeDisputeId, stripePaymentIntentId } from '../common/stripe-ids';
import type { DisputeSnapshot, StripeEvent, StripeGateway } from '../stripe/stripe-gateway';
import type { StripeEventHandlerRegistry } from '../stripe/webhooks/stripe-event-handler-registry';
import { ChargeDisputeDb, type DisputedAuction } from './charge-dispute.db';
import { ChargeDisputeHandler } from './charge-dispute.handler';

function eventWith(
  type: string,
  data: Record<string, unknown> = { id: 'dp_1' },
  accountId: StripeEvent['accountId'] = null,
): StripeEvent {
  return {
    id: 'evt_1',
    type,
    created: new Date('2026-12-14T10:00:00Z'),
    accountId,
    livemode: false,
    apiVersion: null,
    data,
  };
}

function dispute(overrides: Partial<DisputeSnapshot> = {}): DisputeSnapshot {
  return {
    id: stripeDisputeId('dp_1'),
    paymentIntentId: stripePaymentIntentId('pi_1'),
    amountCents: cents(5_000),
    status: 'open',
    evidenceDueBy: new Date('2026-12-28T23:59:59Z'),
    reason: 'fraudulent',
    ...overrides,
  };
}

function disputedAuction(overrides: Partial<DisputedAuction> = {}): DisputedAuction {
  return { auctionId: auctionId('auction-1'), hasTransfer: false, ...overrides };
}

describe('ChargeDisputeHandler', () => {
  let stripe: MockProxy<StripeGateway>;
  let db: MockProxy<ChargeDisputeDb>;
  let registry: MockProxy<StripeEventHandlerRegistry>;
  let alerts: MockProxy<AlertRouterService>;
  let handler: ChargeDisputeHandler;
  let warnLog: ReturnType<typeof vi.spyOn>;
  let errorLog: ReturnType<typeof vi.spyOn>;
  let infoLog: ReturnType<typeof vi.spyOn>;
  let debugLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnLog = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    infoLog = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    debugLog = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    stripe = mock<StripeGateway>();
    db = mock<ChargeDisputeDb>();
    registry = mock<StripeEventHandlerRegistry>();
    alerts = mock<AlertRouterService>();
    stripe.retrieveDispute.mockResolvedValue(dispute());
    db.findAuctionByPaymentIntent.mockResolvedValue(disputedAuction());
    handler = new ChargeDisputeHandler(stripe, db, registry, alerts);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('onModuleInit', () => {
    it('registers itself', () => {
      handler.onModuleInit();

      expect(registry.register).toHaveBeenCalledWith(handler);
    });
  });

  describe('handles', () => {
    it.each(['charge.dispute.created', 'charge.dispute.updated', 'charge.dispute.closed'])('accepts %s', (type) => {
      expect(handler.handles(type)).toBe(true);
    });

    it.each(['charge.refunded', 'charge.dispute.funds_withdrawn', 'payment_intent.succeeded'])('rejects %s', (type) => {
      expect(handler.handles(type)).toBe(false);
    });
  });

  describe('when the channel is connect', () => {
    it('ignores the event', async () => {
      await handler.handle(eventWith('charge.dispute.created', { id: 'dp_1' }, stripeConnectAccountId('acct_1')));

      expect(stripe.retrieveDispute).not.toHaveBeenCalled();
    });
  });

  describe('when the dispute id is malformed', () => {
    it.each([{ id: 'bogus' }, { id: 42 }, {}])('logs an error and does nothing for %j', async (data) => {
      await handler.handle(eventWith('charge.dispute.created', data));

      expect(errorLog).toHaveBeenCalledTimes(1);
      expect(stripe.retrieveDispute).not.toHaveBeenCalled();
    });
  });

  describe('when the dispute is re-read', () => {
    it('reads it from stripe by id, not from the payload', async () => {
      await handler.handle(eventWith('charge.dispute.created', { id: 'dp_1', amount: 1 }));

      expect(stripe.retrieveDispute).toHaveBeenCalledWith('dp_1');
    });
  });

  describe('when stripe cannot be reached', () => {
    it('lets the error propagate so the event is retried', async () => {
      stripe.retrieveDispute.mockRejectedValue(new StripeUnavailableError());

      await expect(handler.handle(eventWith('charge.dispute.created'))).rejects.toBeInstanceOf(StripeUnavailableError);
    });
  });

  describe('when the payment intent is unknown', () => {
    beforeEach(() => {
      db.findAuctionByPaymentIntent.mockResolvedValue(null);
    });

    it('warns with stripe_dispute_unmatched', async () => {
      await handler.handle(eventWith('charge.dispute.created'));

      expect(warnLog).toHaveBeenCalledWith(
        'stripe_dispute_unmatched dispute=dp_1 payment_intent=pi_1 amount_cents=5000 reason=fraudulent ' +
          'evidence_due_by=2026-12-28T23:59:59.000Z event=charge.dispute.created',
      );
      expect(errorLog).not.toHaveBeenCalled();
    });
  });

  describe('when the dispute carries no payment intent', () => {
    beforeEach(() => {
      stripe.retrieveDispute.mockResolvedValue(dispute({ paymentIntentId: null }));
    });

    it('warns with stripe_dispute_unmatched without querying the db', async () => {
      await handler.handle(eventWith('charge.dispute.created'));

      expect(warnLog).toHaveBeenCalledWith(expect.stringContaining('stripe_dispute_unmatched'));
      expect(db.findAuctionByPaymentIntent).not.toHaveBeenCalled();
    });
  });

  describe('when the event is charge.dispute.created', () => {
    it('logs stripe_dispute_opened as an error with the details', async () => {
      await handler.handle(eventWith('charge.dispute.created'));

      expect(errorLog).toHaveBeenCalledWith(
        'stripe_dispute_opened dispute=dp_1 auction=auction-1 amount_cents=5000 reason=fraudulent ' +
          'evidence_due_by=2026-12-28T23:59:59.000Z already_paid_out=false',
      );
    });

    it('notifies a minimal alert without amount or reason', async () => {
      await handler.handle(eventWith('charge.dispute.created'));

      expect(alerts.notify).toHaveBeenCalledWith({
        code: 'stripe_dispute_opened',
        severity: 'error',
        text:
          'stripe_dispute_opened dispute=dp_1 auction=auction-1 ' +
          'evidence_due_by=2026-12-28T23:59:59.000Z already_paid_out=false',
      });
    });

    describe('when the auction is already paid out', () => {
      it('flags already_paid_out=true', async () => {
        db.findAuctionByPaymentIntent.mockResolvedValue(disputedAuction({ hasTransfer: true }));

        await handler.handle(eventWith('charge.dispute.created'));

        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('already_paid_out=true'));
      });
    });

    describe('when there is no evidence due date', () => {
      it('logs evidence_due_by=none', async () => {
        stripe.retrieveDispute.mockResolvedValue(dispute({ evidenceDueBy: null }));

        await handler.handle(eventWith('charge.dispute.created'));

        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('evidence_due_by=none'));
      });
    });
  });

  describe('when the event is not charge.dispute.created', () => {
    it('does not notify', async () => {
      await handler.handle(eventWith('charge.dispute.closed'));

      expect(alerts.notify).not.toHaveBeenCalled();
    });
  });

  describe('when the event is charge.dispute.closed', () => {
    describe('when the dispute was lost', () => {
      it('logs stripe_dispute_closed as an error', async () => {
        stripe.retrieveDispute.mockResolvedValue(dispute({ status: 'lost' }));

        await handler.handle(eventWith('charge.dispute.closed'));

        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('stripe_dispute_closed dispute=dp_1'));
        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('status=lost'));
      });
    });

    describe('when the dispute was won', () => {
      beforeEach(() => {
        stripe.retrieveDispute.mockResolvedValue(dispute({ status: 'won' }));
      });

      it('logs stripe_dispute_closed at info level', async () => {
        await handler.handle(eventWith('charge.dispute.closed'));

        expect(infoLog).toHaveBeenCalledWith(expect.stringContaining('stripe_dispute_closed dispute=dp_1'));
        expect(errorLog).not.toHaveBeenCalled();
      });
    });
  });

  describe('when the event is charge.dispute.updated', () => {
    describe('when the dispute is still open', () => {
      it('logs at debug only', async () => {
        await handler.handle(eventWith('charge.dispute.updated'));

        expect(debugLog).toHaveBeenCalledWith(expect.stringContaining('dp_1'));
        expect(errorLog).not.toHaveBeenCalled();
        expect(infoLog).not.toHaveBeenCalled();
      });
    });

    describe('when the dispute is now lost', () => {
      it('logs stripe_dispute_closed as an error', async () => {
        stripe.retrieveDispute.mockResolvedValue(dispute({ status: 'lost' }));

        await handler.handle(eventWith('charge.dispute.updated'));

        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('stripe_dispute_lost_update dispute=dp_1'));
        expect(errorLog).not.toHaveBeenCalledWith(expect.stringContaining('stripe_dispute_closed'));
      });
    });
  });
});
