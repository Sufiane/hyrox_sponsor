import { Module } from '@nestjs/common';
import { StripeModule } from '../stripe/stripe.module';
import { BidderTokenModule } from './bidder-token.module';
import { BidderController } from './bidder.controller';
import { BidderDb } from './bidder.db';
import { BidderService } from './bidder.service';
import { SetupIntentSucceededHandler } from './setup-intent-succeeded.handler';
import { CreatePaymentSetupModule } from './usecases/create-payment-setup/create-payment-setup.module';
import { RedeemBidderRecoveryModule } from './usecases/redeem-bidder-recovery/redeem-bidder-recovery.module';
import { RequestBidderRecoveryModule } from './usecases/request-bidder-recovery/request-bidder-recovery.module';
import { ReissueBidderTokenModule } from './usecases/reissue-bidder-token/reissue-bidder-token.module';
import { SyncPaymentMethodModule } from './usecases/sync-payment-method/sync-payment-method.module';

@Module({
  controllers: [BidderController],
  imports: [
    BidderTokenModule,
    StripeModule,
    CreatePaymentSetupModule,
    SyncPaymentMethodModule,
    ReissueBidderTokenModule,
    RequestBidderRecoveryModule,
    RedeemBidderRecoveryModule,
  ],
  providers: [BidderService, BidderDb, SetupIntentSucceededHandler],
  exports: [BidderService, BidderTokenModule],
})
export class BiddersModule {}
