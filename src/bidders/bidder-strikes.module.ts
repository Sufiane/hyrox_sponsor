import { Module } from '@nestjs/common';
import { StaffAuthModule } from '../staff-auth/staff-auth.module';
import { BidderStrikeConfigModule } from './bidder-strike-config.module';
import { BidderStrikeDb } from './bidder-strike.db';
import { BidderStrikeService } from './bidder-strike.service';
import { StaffBidderStrikeController } from './staff-bidder-strike.controller';
import { BanBidderModule } from './usecases/ban-bidder/ban-bidder.module';
import { ReverseBidderStrikeModule } from './usecases/reverse-bidder-strike/reverse-bidder-strike.module';
import { UnbanBidderModule } from './usecases/unban-bidder/unban-bidder.module';

@Module({
  imports: [StaffAuthModule, BidderStrikeConfigModule, ReverseBidderStrikeModule, BanBidderModule, UnbanBidderModule],
  controllers: [StaffBidderStrikeController],
  providers: [BidderStrikeService, BidderStrikeDb],
})
export class BidderStrikesModule {}
