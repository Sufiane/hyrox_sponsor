import { Module } from '@nestjs/common';
import { BidderTokenModule } from '../../../bidders/bidder-token.module';
import { RaiseDisputeUsecase } from './raise-dispute.usecase';
import { RaiseDisputeUsecaseDb } from './raise-dispute.usecase.db';

@Module({
  imports: [BidderTokenModule],
  providers: [RaiseDisputeUsecase, RaiseDisputeUsecaseDb],
  exports: [RaiseDisputeUsecase],
})
export class RaiseDisputeModule {}
