import { Logger } from '@nestjs/common';
import { mock, type MockProxy } from 'vitest-mock-extended';
import { stripeConnectAccountId } from '../common/stripe-ids';
import type { StripeEvent } from '../stripe/stripe-gateway';
import type { StripeEventHandlerRegistry } from '../stripe/webhooks/stripe-event-handler-registry';
import type { AuctionService } from './auction.service';
import { PaymentIntentHandler } from './payment-intent.handler';

function eventWith(
  type: string,
  data: Record<string, unknown> = { id: 'pi_1' },
  accountId: StripeEvent['accountId'] = null,
): StripeEvent {
  return {
    id: 'evt_1',
    type,
    created: new Date('2026-12-11T10:00:00Z'),
    accountId,
    livemode: false,
    apiVersion: null,
    data,
  };
}

describe('PaymentIntentHandler', () => {
  let auctions: MockProxy<AuctionService>;
  let registry: MockProxy<StripeEventHandlerRegistry>;
  let handler: PaymentIntentHandler;
  let warnLog: ReturnType<typeof vi.spyOn>;
  let errorLog: ReturnType<typeof vi.spyOn>;
  let debugLog: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnLog = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    errorLog = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    debugLog = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    auctions = mock<AuctionService>();
    registry = mock<StripeEventHandlerRegistry>();
    handler = new PaymentIntentHandler(auctions, registry);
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
    it.each(['payment_intent.succeeded', 'payment_intent.canceled', 'payment_intent.payment_failed'])(
      'accepts %s',
      (type) => {
        expect(handler.handles(type)).toBe(true);
      },
    );

    it.each(['payment_intent.created', 'setup_intent.succeeded'])('rejects %s', (type) => {
      expect(handler.handles(type)).toBe(false);
    });
  });

  describe.each(['payment_intent.succeeded', 'payment_intent.canceled'])('when the event is %s', (type) => {
    it('reconciles the payment intent', async () => {
      await handler.handle(eventWith(type));

      expect(auctions.reconcilePaymentIntent).toHaveBeenCalledWith('pi_1');
    });

    it('logs the reconciliation result', async () => {
      auctions.reconcilePaymentIntent.mockResolvedValue('voided');

      await handler.handle(eventWith(type));

      expect(debugLog).toHaveBeenCalledWith(expect.stringContaining('voided'));
    });

    describe('when reconciliation throws', () => {
      it('propagates so the claim is released', async () => {
        auctions.reconcilePaymentIntent.mockRejectedValue(new Error('stripe_unavailable'));

        await expect(handler.handle(eventWith(type))).rejects.toThrow('stripe_unavailable');
      });
    });

    describe('when the event belongs to a connected account', () => {
      it('does nothing', async () => {
        await handler.handle(eventWith(type, { id: 'pi_1' }, stripeConnectAccountId('acct_1')));

        expect(auctions.reconcilePaymentIntent).not.toHaveBeenCalled();
      });
    });

    describe.each([
      ['the id is missing', {}],
      ['the id is not a string', { id: 42 }],
      ['the id is malformed', { id: 'bad' }],
    ])('when %s', (_label, data) => {
      it('acks without calling the service', async () => {
        await expect(handler.handle(eventWith(type, data))).resolves.toBeUndefined();
        expect(auctions.reconcilePaymentIntent).not.toHaveBeenCalled();
      });

      it('logs an error', async () => {
        await handler.handle(eventWith(type, data));

        expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('evt_1'));
      });
    });
  });

  describe('when the payment failed', () => {
    it('logs a warning without reconciling', async () => {
      await handler.handle(eventWith('payment_intent.payment_failed'));

      expect(warnLog).toHaveBeenCalledWith(expect.stringContaining('pi_1'));
      expect(auctions.reconcilePaymentIntent).not.toHaveBeenCalled();
    });
  });
});
