import { Module } from '@nestjs/common';
import { BanBidderUsecase } from './ban-bidder.usecase';
import { BanBidderUsecaseDb } from './ban-bidder.usecase.db';

@Module({
  providers: [BanBidderUsecase, BanBidderUsecaseDb],
  exports: [BanBidderUsecase],
})
export class BanBidderModule {}
