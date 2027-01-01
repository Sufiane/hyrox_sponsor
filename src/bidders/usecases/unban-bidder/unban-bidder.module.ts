import { Module } from '@nestjs/common';
import { UnbanBidderUsecase } from './unban-bidder.usecase';
import { UnbanBidderUsecaseDb } from './unban-bidder.usecase.db';

@Module({
  providers: [UnbanBidderUsecase, UnbanBidderUsecaseDb],
  exports: [UnbanBidderUsecase],
})
export class UnbanBidderModule {}
