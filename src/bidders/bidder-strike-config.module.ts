import { Module } from '@nestjs/common';
import { BidderStrikeConfig } from './bidder-strike.config';

@Module({
  providers: [BidderStrikeConfig],
  exports: [BidderStrikeConfig],
})
export class BidderStrikeConfigModule {}
