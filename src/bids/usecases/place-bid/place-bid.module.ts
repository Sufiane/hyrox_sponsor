import { Module } from '@nestjs/common';
import { BidderTokenModule } from '../../../bidders/bidder-token.module';
import { EscrowModule } from '../../../escrow/escrow.module';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { OutbidNotifier } from './outbid-notifier';
import { PlaceBidUsecase } from './place-bid.usecase';
import { PlaceBidUsecaseDb } from './place-bid.usecase.db';

@Module({
  imports: [BidderTokenModule, StripeModule, EscrowModule, NotificationsModule],
  providers: [PlaceBidUsecase, PlaceBidUsecaseDb, OutbidNotifier],
  exports: [PlaceBidUsecase],
})
export class PlaceBidModule {}
