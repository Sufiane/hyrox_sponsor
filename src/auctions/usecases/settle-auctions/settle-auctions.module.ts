import { Module } from '@nestjs/common';
import { EscrowModule } from '../../../escrow/escrow.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { SettleAuctionsUsecase } from './settle-auctions.usecase';
import { SettleAuctionsUsecaseDb } from './settle-auctions.usecase.db';

@Module({
  imports: [StripeModule, EscrowModule],
  providers: [SettleAuctionsUsecase, SettleAuctionsUsecaseDb],
  exports: [SettleAuctionsUsecase],
})
export class SettleAuctionsModule {}
