import { Module } from '@nestjs/common';
import { AlertingModule } from '../alerting/alerting.module';
import { AuctionDb } from './auction.db';
import { ChargeDisputeDb } from './charge-dispute.db';
import { ChargeDisputeHandler } from './charge-dispute.handler';
import { AuctionSchedulerTask } from './auction-scheduler.task';
import { PaymentIntentHandler } from './payment-intent.handler';
import { PaymentReconciliationTask } from './payment-reconciliation.task';
import { AuctionService } from './auction.service';
import { StripeModule } from '../stripe/stripe.module';
import { CloseAuctionsModule } from './usecases/close-auctions/close-auctions.module';
import { ExpireProofsModule } from './usecases/expire-proofs/expire-proofs.module';
import { MaterializeAuctionsModule } from './usecases/materialize-auctions/materialize-auctions.module';
import { OpenPaymentRecoveryModule } from './usecases/open-payment-recovery/open-payment-recovery.module';
import { PaymentRecoveryController } from './payment-recovery.controller';
import { NotifyBlockedPayoutsModule } from './usecases/notify-blocked-payouts/notify-blocked-payouts.module';
import { NotifyHeldAuctionsModule } from './usecases/notify-held-auctions/notify-held-auctions.module';
import { NotifyPreOpenPayoutsModule } from './usecases/notify-pre-open-payouts/notify-pre-open-payouts.module';
import { OpenAuctionsModule } from './usecases/open-auctions/open-auctions.module';
import { PayoutAuctionsModule } from './usecases/payout-auctions/payout-auctions.module';
import { ReconcilePaymentsModule } from './usecases/reconcile-payments/reconcile-payments.module';
import { ResolvePaymentActionsModule } from './usecases/resolve-payment-actions/resolve-payment-actions.module';
import { ResolveStuckSettlementModule } from './usecases/resolve-stuck-settlement/resolve-stuck-settlement.module';
import { SettleAuctionsModule } from './usecases/settle-auctions/settle-auctions.module';
import { StaffBlockedPayoutsModule } from './usecases/staff-blocked-payouts/staff-blocked-payouts.module';

@Module({
  controllers: [PaymentRecoveryController],
  imports: [
    AlertingModule,
    MaterializeAuctionsModule,
    OpenAuctionsModule,
    NotifyPreOpenPayoutsModule,
    NotifyHeldAuctionsModule,
    NotifyBlockedPayoutsModule,
    StaffBlockedPayoutsModule,
    CloseAuctionsModule,
    SettleAuctionsModule,
    ResolveStuckSettlementModule,
    ResolvePaymentActionsModule,
    OpenPaymentRecoveryModule,
    PayoutAuctionsModule,
    ExpireProofsModule,
    ReconcilePaymentsModule,
    StripeModule,
  ],
  providers: [
    AuctionService,
    AuctionDb,
    AuctionSchedulerTask,
    PaymentReconciliationTask,
    PaymentIntentHandler,
    ChargeDisputeHandler,
    ChargeDisputeDb,
  ],
  exports: [AuctionService],
})
export class AuctionsModule {}
