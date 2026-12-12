import { Module } from '@nestjs/common';
import { EscrowModule } from '../../../escrow/escrow.module';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { PaymentRecoveryTokenModule } from '../../payment-recovery-token.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { RunnerUpFallback } from './runner-up-fallback';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';
import { SettlementNotifier } from './settlement-notifier';

@Module({
  imports: [StripeModule, EscrowModule, NotificationsModule, PaymentRecoveryTokenModule],
  providers: [SettleAuctionsUsecase, SettleAuctionsUsecaseDb, SettlementNotifier, RunnerUpFallback],
  exports: [SettleAuctionsUsecase, SettleAuctionsUsecaseDb, RunnerUpFallback, SettlementNotifier],
})
export class SettleAuctionsModule {}
