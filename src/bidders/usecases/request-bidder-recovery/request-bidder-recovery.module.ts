import { Module } from '@nestjs/common';
import { NotificationsModule } from '../../../notifications/notifications.module';
import { BidderRecoveryTokenModule } from '../../bidder-recovery-token.module';
import { RequestBidderRecoveryUsecase } from './request-bidder-recovery.usecase';
import { RequestBidderRecoveryUsecaseDb } from './request-bidder-recovery.usecase.db';

@Module({
  imports: [BidderRecoveryTokenModule, NotificationsModule],
  providers: [RequestBidderRecoveryUsecase, RequestBidderRecoveryUsecaseDb],
  exports: [RequestBidderRecoveryUsecase],
})
export class RequestBidderRecoveryModule {}
