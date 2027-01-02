import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AlertRouterService } from '../alerting/alert-router.service';
import { InvalidValueError } from '../common/domain-error';
import { stripeDisputeId, type StripeDisputeId } from '../common/stripe-ids';
import { StripeGateway, type DisputeSnapshot, type StripeEvent } from '../stripe/stripe-gateway';
import { StripeEventHandler } from '../stripe/webhooks/stripe-event-handler';
import { StripeEventHandlerRegistry } from '../stripe/webhooks/stripe-event-handler-registry';
import { ChargeDisputeDb, type DisputedAuction } from './charge-dispute.db';

const CREATED_EVENT = 'charge.dispute.created';
const UPDATED_EVENT = 'charge.dispute.updated';
const CLOSED_EVENT = 'charge.dispute.closed';
const HANDLED_EVENTS: ReadonlySet<string> = new Set([CREATED_EVENT, UPDATED_EVENT, CLOSED_EVENT]);

@Injectable()
export class ChargeDisputeHandler extends StripeEventHandler implements OnModuleInit {
  private readonly logger = new Logger(ChargeDisputeHandler.name);

  constructor(
    private readonly stripe: StripeGateway,
    private readonly db: ChargeDisputeDb,
    private readonly registry: StripeEventHandlerRegistry,
    private readonly alerts: AlertRouterService,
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

    const disputeId = this.parseId(event);

    if (disputeId === null) {
      return;
    }

    const dispute = await this.stripe.retrieveDispute(disputeId);
    const auction =
      dispute.paymentIntentId === null ? null : await this.db.findAuctionByPaymentIntent(dispute.paymentIntentId);

    if (auction === null) {
      this.logger.warn(
        `stripe_dispute_unmatched dispute=${dispute.id} payment_intent=${dispute.paymentIntentId ?? 'none'} ` +
          `amount_cents=${dispute.amountCents} reason=${dispute.reason} ` +
          `evidence_due_by=${this.dueBy(dispute)} event=${event.type}`,
      );

      return;
    }

    await this.report(event.type, dispute, auction);
  }

  private async report(eventType: string, dispute: DisputeSnapshot, auction: DisputedAuction): Promise<void> {
    const base = `dispute=${dispute.id} auction=${auction.auctionId}`;

    if (eventType === CREATED_EVENT) {
      this.logger.error(
        `stripe_dispute_opened ${base} amount_cents=${dispute.amountCents} reason=${dispute.reason} ` +
          `evidence_due_by=${this.dueBy(dispute)} already_paid_out=${auction.hasTransfer}`,
      );
      await this.alertOpened(base, dispute, auction);

      return;
    }

    const line = `${base} status=${dispute.status}`;

    if (eventType === CLOSED_EVENT) {
      if (dispute.status === 'lost') {
        this.logger.error(`stripe_dispute_closed ${line}`);
      } else {
        this.logger.log(`stripe_dispute_closed ${line}`);
      }

      return;
    }

    if (dispute.status === 'lost') {
      this.logger.error(`stripe_dispute_lost_update ${line}`);

      return;
    }

    this.logger.debug(`Dispute ${dispute.id} updated, status=${dispute.status}`);
  }

  private async alertOpened(base: string, dispute: DisputeSnapshot, auction: DisputedAuction): Promise<void> {
    await this.alerts.notify({
      code: 'stripe_dispute_opened',
      severity: 'error',
      text: `stripe_dispute_opened ${base} evidence_due_by=${this.dueBy(dispute)} already_paid_out=${auction.hasTransfer}`,
    });
  }

  private dueBy(dispute: DisputeSnapshot): string {
    return dispute.evidenceDueBy === null ? 'none' : dispute.evidenceDueBy.toISOString();
  }

  private parseId(event: StripeEvent): StripeDisputeId | null {
    const { id } = event.data;

    if (typeof id !== 'string') {
      this.logger.error(`Webhook ${event.id} (${event.type}): malformed dispute id, ignored`);

      return null;
    }

    try {
      return stripeDisputeId(id);
    } catch (error) {
      if (!(error instanceof InvalidValueError)) {
        throw error;
      }

      this.logger.error(`Webhook ${event.id} (${event.type}): malformed dispute id, ignored`);

      return null;
    }
  }
}
