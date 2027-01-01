import { Module } from '@nestjs/common';
import { BidderStrikeConfigModule } from '../../../bidders/bidder-strike-config.module';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { StripeModule } from '../../../stripe/stripe.module';
import { DisputeNotifier } from '../../dispute-notifier';
import { ResolveDisputeUsecase } from './resolve-dispute.usecase';
import { ResolveDisputeUsecaseDb } from './resolve-dispute.usecase.db';

@Module({
  imports: [BidderStrikeConfigModule, StripeModule, NotificationsModule],
  providers: [ResolveDisputeUsecase, ResolveDisputeUsecaseDb, DisputeNotifier],
  exports: [ResolveDisputeUsecase],
})
export class ResolveDisputeModule {}
