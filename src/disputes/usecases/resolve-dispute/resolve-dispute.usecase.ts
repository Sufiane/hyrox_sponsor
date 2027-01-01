import { Injectable, Logger } from '@nestjs/common';
import { normalizeEmail, type NormalizedEmail } from '../../../common/email';
import { ConflictError, InvalidValueError, NotFoundError } from '../../../common/domain-error';
import type { DisputeId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import { Notifier } from '../../../notifications/notifier';
import { athleteBanMessage } from '../../../trust/athlete-ban-message';
import type { NewBan } from '../../../trust/new-ban';
import { StripeGateway } from '../../../stripe/stripe-gateway';
import type { DisputeDecision } from '../../dispute-messages';
import { DisputeNotifier } from '../../dispute-notifier';
import { errorClass } from '../../error-class';
import type { ResolveDisputeInput } from './resolve-dispute-input';
import { ResolveDisputeUsecaseDb, type ResolveContext } from './resolve-dispute.usecase.db';

@Injectable()
export class ResolveDisputeUsecase {
  private readonly logger = new Logger(ResolveDisputeUsecase.name);

  constructor(
    private readonly db: ResolveDisputeUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly notifier: Notifier,
    private readonly disputeNotifier: DisputeNotifier,
  ) {}

  async execute(input: ResolveDisputeInput): Promise<void> {
    const resolutionNotes = normalizeNotes(input.resolutionNotes);
    const context = await this.db.findResolveContext(input.disputeId);
    const resolved = this.assertResolvable(input.disputeId, context);

    if (input.decision === 'REFUND') {
      await this.refund(input.disputeId, resolved, resolutionNotes);

      return;
    }

    await this.uphold(input.disputeId, resolved, resolutionNotes);
  }

  private assertResolvable(disputeId: DisputeId, context: ResolveContext | null): ResolveContext {
    if (context === null) {
      this.logger.warn(`Dispute ${disputeId} not found`);

      throw new NotFoundError('dispute_not_found');
    }

    if (context.status === 'RESOLVED_REFUND' || context.status === 'RESOLVED_UPHELD') {
      this.logger.warn(`Dispute ${disputeId} with status ${context.status} is already resolved`);

      throw new ConflictError('dispute_already_resolved');
    }

    if (context.outcome !== 'DISPUTED') {
      this.logger.error(
        `Dispute ${disputeId} on auction ${context.auctionId} outcome ${context.outcome} is not actionable`,
      );

      throw new ConflictError('dispute_not_actionable');
    }

    return context;
  }

  private async refund(disputeId: DisputeId, context: ResolveContext, resolutionNotes: string | null): Promise<void> {
    if (
      context.wonBid === null ||
      context.captured === null ||
      context.captured.amountCents !== context.wonBid.amountCents
    ) {
      this.logger.error(
        `Dispute ${disputeId} on auction ${context.auctionId} captured amount does not match the won bid`,
      );

      throw new InvalidValueError('captured_amount_mismatch');
    }

    if (context.transferId !== null) {
      this.logger.error(
        `Dispute ${disputeId} on auction ${context.auctionId} has stripe transfer ${context.transferId}`,
      );

      throw new ConflictError('dispute_refund_blocked');
    }

    await this.stripe.createRefund({
      paymentIntentId: context.captured.paymentIntentId,
      amountCents: context.captured.amountCents,
      idempotencyKey: `dispute-refund:${disputeId}`,
    });

    const outcome = await this.db.refund({
      disputeId,
      auctionId: context.auctionId,
      athleteId: context.athleteId,
      bidId: context.wonBid.bidId,
      paymentIntentId: context.captured.paymentIntentId,
      amountCents: context.captured.amountCents,
      resolutionNotes,
      at: new Date(),
    });

    if (outcome.resolved) {
      this.logger.log(`Dispute ${disputeId} resolved with a refund on auction ${context.auctionId}`);

      if (outcome.ban !== null) {
        this.logger.warn(
          `Athlete ${context.athleteId} was banned by the refunded dispute ${disputeId} on auction ${context.auctionId}`,
        );

        await this.notifyBan(context, outcome.ban);
      }

      await this.notifyResolved(disputeId, context, resolutionNotes, 'REFUND', context.captured.amountCents);

      return;
    }

    await this.throwForMiss(disputeId);
  }

  private async uphold(disputeId: DisputeId, context: ResolveContext, resolutionNotes: string | null): Promise<void> {
    if (context.hasRefunded) {
      this.logger.error(`Dispute ${disputeId} on auction ${context.auctionId} already has a refunded ledger row`);

      throw new ConflictError('dispute_refund_blocked');
    }

    // Ledger check misses a Stripe refund not yet written to the DB, so consult Stripe before the tx.
    if (context.captured !== null) {
      const refunded = await this.stripe.hasRefund(context.captured.paymentIntentId);

      if (refunded) {
        this.logger.error(`Dispute ${disputeId} on auction ${context.auctionId} already has a Stripe refund`);

        throw new ConflictError('dispute_refund_blocked');
      }
    }

    // Residual: Stripe list is eventually consistent and later dashboard refunds slip through.
    const outcome = context.proofStatus === 'APPROVED' ? 'PROOF_APPROVED' : 'AWAITING_PROOF';

    const result = await this.db.uphold({
      disputeId,
      auctionId: context.auctionId,
      bidderId: context.raisedBy,
      outcome,
      paymentIntentId: context.captured?.paymentIntentId ?? null,
      resolutionNotes,
      at: new Date(),
    });

    if (result.resolved) {
      this.logger.log(`Dispute ${disputeId} upheld on auction ${context.auctionId}, auction restored to ${outcome}`);

      await this.notifyResolved(disputeId, context, resolutionNotes, 'UPHELD', context.wonBid?.amountCents ?? null);

      return;
    }

    if (result.blocked === true) {
      this.logger.error(`Dispute ${disputeId} on auction ${context.auctionId} refunded before the uphold tx`);

      throw new ConflictError('dispute_refund_blocked');
    }

    await this.throwForMiss(disputeId);
  }

  private async notifyResolved(
    disputeId: DisputeId,
    context: ResolveContext,
    resolutionNotes: string | null,
    decision: DisputeDecision,
    amountCents: Cents | null,
  ): Promise<void> {
    try {
      await this.disputeNotifier.resolved(
        {
          disputeId,
          auctionId: context.auctionId,
          zone: context.zone,
          raceName: context.raceName,
          bidderEmail: this.bidderEmailOrNull(disputeId, context.bidderEmail),
          athleteEmail: normalizeEmail(context.athleteEmail),
          athleteName: context.athleteName,
          amountCents,
          resolutionNotes,
        },
        decision,
      );
    } catch (error) {
      this.logger.warn(`Dispute ${disputeId} notification skipped: ${errorClass(error)}`);
    }
  }

  private bidderEmailOrNull(disputeId: DisputeId, email: string | null): NormalizedEmail | null {
    if (email === null) {
      return null;
    }

    try {
      return normalizeEmail(email);
    } catch (error) {
      this.logger.warn(`Dispute ${disputeId} bidder notification skipped: ${errorClass(error)}`);

      return null;
    }
  }

  private async notifyBan(context: ResolveContext, ban: NewBan): Promise<void> {
    try {
      await this.notifier.send(
        athleteBanMessage({
          athleteId: context.athleteId,
          athleteName: context.athleteName,
          athleteEmail: normalizeEmail(context.athleteEmail),
          activeCount: ban.activeCount,
          bannedAt: ban.bannedAt,
        }),
      );
    } catch (error) {
      this.logger.warn(`Athlete ${context.athleteId} ban notification skipped: ${errorClass(error)}`);
    }
  }

  private async throwForMiss(disputeId: DisputeId): Promise<never> {
    const context = await this.db.findResolveContext(disputeId);

    this.assertResolvable(disputeId, context);

    this.logger.warn(`Dispute ${disputeId} lost a race with a concurrent change`);

    throw new ConflictError('dispute_already_resolved');
  }
}

function normalizeNotes(notes: string | null): string | null {
  if (notes === null) {
    return null;
  }

  const trimmed = notes.trim();

  return trimmed === '' ? null : trimmed;
}
