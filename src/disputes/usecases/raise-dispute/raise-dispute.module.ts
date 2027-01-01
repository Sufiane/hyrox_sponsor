import { Module } from '@nestjs/common';
import { BidderTokenModule } from '../../../bidders/bidder-token.module';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { DisputeNotifier } from '../../dispute-notifier';
import { RaiseDisputeUsecase } from './raise-dispute.usecase';
import { RaiseDisputeUsecaseDb } from './raise-dispute.usecase.db';

@Module({
  imports: [BidderTokenModule, NotificationsModule],
  providers: [RaiseDisputeUsecase, RaiseDisputeUsecaseDb, DisputeNotifier],
  exports: [RaiseDisputeUsecase],
})
export class RaiseDisputeModule {}
