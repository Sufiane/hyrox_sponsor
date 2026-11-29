import { Module } from '@nestjs/common';
import { StripeModule } from '../../../stripe/stripe.module';
import { BidderTokenModule } from '../../bidder-token.module';
import { SyncPaymentMethodModule } from '../sync-payment-method/sync-payment-method.module';
import { ReissueBidderTokenUsecase } from './reissue-bidder-token.usecase';
import { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

@Module({
  imports: [StripeModule, BidderTokenModule, SyncPaymentMethodModule],
  providers: [ReissueBidderTokenUsecase, ReissueBidderTokenUsecaseDb],
  exports: [ReissueBidderTokenUsecase],
})
export class ReissueBidderTokenModule {}
