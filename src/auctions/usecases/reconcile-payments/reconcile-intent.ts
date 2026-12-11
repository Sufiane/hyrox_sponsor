import { Injectable, Logger } from '@nestjs/common';
import { EscrowTransactionService } from '../../../escrow/escrow-transaction.service';
import { StripeGateway, type IntentSnapshot } from '../../../stripe/stripe-gateway';
import {
  decideReconciliation,
  type FlagCode,
  type ReconciliationAction,
  type ReconciliationFacts,
} from './decide-reconciliation';
import { ReconcilePaymentsUsecaseDb } from './reconcile-payments.usecase.db';

export type ReconciliationResult = 'none' | 'canceled' | 'released' | 'voided' | 'flagged';

const DECIDABLE: ReadonlySet<string> = new Set(['requires_capture', 'canceled', 'succeeded', 'processing']);
const FOREIGN_FLAGS: ReadonlySet<FlagCode> = new Set(['unknown_hold', 'unknown_charge']);

@Injectable()
export class IntentReconciler {
  private readonly logger = new Logger(IntentReconciler.name);

  constructor(
    private readonly db: ReconcilePaymentsUsecaseDb,
    private readonly stripe: StripeGateway,
    private readonly escrow: EscrowTransactionService,
  ) {}

  async reconcile(intent: IntentSnapshot): Promise<ReconciliationResult> {
    if (!DECIDABLE.has(intent.status)) {
      return 'none';
    }

    const action = decideReconciliation(await this.gather(intent));

    return this.apply(intent, action);
  }

  private async gather(intent: IntentSnapshot): Promise<ReconciliationFacts> {
    const { origin } = intent;
    const ledger = await this.db.findByIntent(intent.id);

    if (ledger !== null) {
      return { intent, ledger, bid: null, originKnown: true };
    }

    const bid = origin.kind === 'close_charge' ? await this.db.findBid(origin.bidId) : null;
    const originKnown =
      origin.kind === 'bid_hold' ? await this.db.originExists(origin.auctionId, origin.bidderId) : false;

    return { intent, ledger, bid, originKnown };
  }

  private async apply(intent: IntentSnapshot, action: ReconciliationAction): Promise<ReconciliationResult> {
    if (action.kind === 'cancel_orphan') {
      await this.stripe.cancelHold(intent.id);
      this.logger.warn(`Canceled orphan hold ${intent.id} (${this.describeOrigin(intent)})`);

      return 'canceled';
    }

    if (action.kind === 'release_hold') {
      await this.escrow.releaseHold(action.release);
      this.logger.warn(`Released leftover hold ${intent.id} of bid ${action.release.bidId}`);

      return 'released';
    }

    if (action.kind === 'record_voided') {
      await this.escrow.recordLapsedHold(action.release);
      this.logger.log(`Recorded lapsed hold ${intent.id} of bid ${action.release.bidId} as voided`);

      return 'voided';
    }

    if (action.kind === 'flag') {
      this.report(intent, action.code);

      return 'flagged';
    }

    return 'none';
  }

  private report(intent: IntentSnapshot, code: FlagCode): void {
    const message = `payment_reconciliation_${code}: intent ${intent.id} status ${intent.status} amount ${intent.amountCents} (${this.describeOrigin(intent)})`;

    if (FOREIGN_FLAGS.has(code)) {
      this.logger.warn(message);

      return;
    }

    this.logger.error(message);
  }

  private describeOrigin(intent: IntentSnapshot): string {
    const { origin } = intent;

    if (origin.kind === 'unknown') {
      return 'origin unknown';
    }

    const bid = origin.kind === 'close_charge' ? ` bid ${origin.bidId}` : '';

    return `${origin.kind} auction ${origin.auctionId} bidder ${origin.bidderId}${bid}`;
  }
}
