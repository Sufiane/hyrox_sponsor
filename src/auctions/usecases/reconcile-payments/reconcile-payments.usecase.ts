import { Injectable, Logger } from '@nestjs/common';
import type { StripePaymentIntentId } from '../../../common/stripe-ids';
import { StripeGateway, type IntentSnapshot } from '../../../stripe/stripe-gateway';
import { IntentReconciler, type ReconciliationResult } from './reconcile-intent';

export const RECONCILIATION_LOOKBACK_MILLIS = 691_200_000;
export const RECONCILIATION_MIN_AGE_MILLIS = 900_000;

export type ReconcileTotals = {
  scanned: number;
  canceled: number;
  released: number;
  voided: number;
  flagged: number;
  failed: number;
};

@Injectable()
export class ReconcilePaymentsUsecase {
  private readonly logger = new Logger(ReconcilePaymentsUsecase.name);

  constructor(
    private readonly stripe: StripeGateway,
    private readonly reconciler: IntentReconciler,
  ) {}

  async execute(now: Date): Promise<ReconcileTotals> {
    const totals: ReconcileTotals = { scanned: 0, canceled: 0, released: 0, voided: 0, flagged: 0, failed: 0 };
    const createdAfter = new Date(now.getTime() - RECONCILIATION_LOOKBACK_MILLIS);
    const createdBefore = new Date(now.getTime() - RECONCILIATION_MIN_AGE_MILLIS);
    let after: StripePaymentIntentId | null = null;

    do {
      const page = await this.stripe.listIntents({ createdAfter, createdBefore, after });

      for (const intent of page.intents) {
        await this.reconcileOne(intent, totals);
      }

      after = page.nextCursor;
    } while (after !== null);

    return totals;
  }

  async executeFor(paymentIntentId: StripePaymentIntentId): Promise<ReconciliationResult> {
    return this.reconciler.reconcile(await this.stripe.retrieveIntent(paymentIntentId));
  }

  private async reconcileOne(intent: IntentSnapshot, totals: ReconcileTotals): Promise<void> {
    totals.scanned += 1;

    try {
      const result = await this.reconciler.reconcile(intent);

      if (result !== 'none') {
        totals[result] += 1;
      }
    } catch (error) {
      totals.failed += 1;
      this.logger.error(
        `Reconciliation of intent ${intent.id} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
