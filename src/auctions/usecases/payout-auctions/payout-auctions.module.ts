import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { PayoutAuctionsUsecase } from './payout-auctions.usecase';
import { PayoutAuctionsUsecaseDb } from './payout-auctions.usecase.db';
import { PayoutNotifier } from './payout-notifier';

@Module({
  imports: [StripeModule, NotificationsModule],
  providers: [PayoutAuctionsUsecase, PayoutAuctionsUsecaseDb, PayoutNotifier],
  exports: [PayoutAuctionsUsecase],
})
export class PayoutAuctionsModule {}
