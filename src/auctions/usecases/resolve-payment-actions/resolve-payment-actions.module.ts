import { Module } from '@nestjs/common';
import { StripeModule } from '../../../stripe/stripe.module';
import { SettleAuctionsModule } from '../settle-auctions/settle-auctions.module';
import { ResolvePaymentActionsUsecase } from './resolve-payment-actions.usecase';
import { ResolvePaymentActionsUsecaseDb } from './resolve-payment-actions.usecase.db';

@Module({
  imports: [StripeModule, SettleAuctionsModule],
  providers: [ResolvePaymentActionsUsecase, ResolvePaymentActionsUsecaseDb],
  exports: [ResolvePaymentActionsUsecase],
})
export class ResolvePaymentActionsModule {}
