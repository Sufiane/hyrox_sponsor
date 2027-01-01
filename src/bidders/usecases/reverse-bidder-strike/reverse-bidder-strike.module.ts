import { Module } from '@nestjs/common';
import { BidderStrikeConfigModule } from '../../bidder-strike-config.module';
import { ReverseBidderStrikeUsecase } from './reverse-bidder-strike.usecase';
import { ReverseBidderStrikeUsecaseDb } from './reverse-bidder-strike.usecase.db';

@Module({
  imports: [BidderStrikeConfigModule],
  providers: [ReverseBidderStrikeUsecase, ReverseBidderStrikeUsecaseDb],
  exports: [ReverseBidderStrikeUsecase],
})
export class ReverseBidderStrikeModule {}
