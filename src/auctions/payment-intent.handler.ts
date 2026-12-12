import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { InvalidValueError } from '../common/domain-error';
import { stripePaymentIntentId, type StripePaymentIntentId } from '../common/stripe-ids';
import type { StripeEvent } from '../stripe/stripe-gateway';
import { StripeEventHandler } from '../stripe/webhooks/stripe-event-handler';
import { StripeEventHandlerRegistry } from '../stripe/webhooks/stripe-event-handler-registry';
import { AuctionService } from './auction.service';

const PAYMENT_FAILED_EVENT = 'payment_intent.payment_failed';
const HANDLED_EVENTS: ReadonlySet<string> = new Set([
  'payment_intent.succeeded',
  'payment_intent.canceled',
  PAYMENT_FAILED_EVENT,
]);

@Injectable()
export class PaymentIntentHandler extends StripeEventHandler implements OnModuleInit {
  private readonly logger = new Logger(PaymentIntentHandler.name);

  constructor(
    private readonly auctions: AuctionService,
    private readonly registry: StripeEventHandlerRegistry,
  ) {
    super();
  }

  onModuleInit(): void {
    this.registry.register(this);
  }

  handles(type: string): boolean {
    return HANDLED_EVENTS.has(type);
  }

  async handle(event: StripeEvent): Promise<void> {
    if (event.accountId != null) {
      this.logger.debug(`Webhook ${event.id} (${event.type}) is for a connected account, ignored`);

      return;
    }

    const paymentIntentId = this.parseId(event);

    if (paymentIntentId === null) {
      return;
    }

    if (event.type === PAYMENT_FAILED_EVENT) {
      this.logger.warn(`Webhook ${event.id}: payment failed on intent ${paymentIntentId}`);

      return;
    }

    const result = await this.auctions.reconcilePaymentIntent(paymentIntentId);

    this.logger.debug(`Webhook ${event.id} (${event.type}): intent ${paymentIntentId} reconciled as ${result}`);
  }

  private parseId(event: StripeEvent): StripePaymentIntentId | null {
    const { id } = event.data;

    if (typeof id !== 'string') {
      this.logger.error(`Webhook ${event.id} (${event.type}): malformed payment intent id, ignored`);

      return null;
    }

    try {
      return stripePaymentIntentId(id);
    } catch (error) {
      if (!(error instanceof InvalidValueError)) {
        throw error;
      }

      this.logger.error(`Webhook ${event.id} (${event.type}): malformed payment intent id, ignored`);

      return null;
    }
  }
}
