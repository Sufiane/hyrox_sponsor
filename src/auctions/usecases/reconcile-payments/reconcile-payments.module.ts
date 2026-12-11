import { Module } from '@nestjs/common';
import { EscrowModule } from '../../../escrow/escrow.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { IntentReconciler } from './reconcile-intent';
import { ReconcilePaymentsUsecase } from './reconcile-payments.usecase';
import { ReconcilePaymentsUsecaseDb } from './reconcile-payments.usecase.db';

@Module({
  imports: [StripeModule, EscrowModule],
  providers: [ReconcilePaymentsUsecase, ReconcilePaymentsUsecaseDb, IntentReconciler],
  exports: [ReconcilePaymentsUsecase],
})
export class ReconcilePaymentsModule {}
