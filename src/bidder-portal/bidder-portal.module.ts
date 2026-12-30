import { Module } from '@nestjs/common';
import { BidderAuthenticatorModule } from './bidder-authenticator.module';
import { BidderPortalController } from './bidder-portal.controller';
import { BidderPortalService } from './bidder-portal.service';
import { GetBidderAuctionModule } from './usecases/get-bidder-auction/get-bidder-auction.module';

@Module({
  imports: [BidderAuthenticatorModule, GetBidderAuctionModule],
  controllers: [BidderPortalController],
  providers: [BidderPortalService],
})
export class BidderPortalModule {}
