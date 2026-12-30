import { Module } from '@nestjs/common';
import { BidderAuthenticatorModule } from '../../bidder-authenticator.module';
import { GetBidderAuctionUsecase } from './get-bidder-auction.usecase';
import { GetBidderAuctionUsecaseDb } from './get-bidder-auction.usecase.db';

@Module({
  imports: [BidderAuthenticatorModule],
  providers: [GetBidderAuctionUsecase, GetBidderAuctionUsecaseDb],
  exports: [GetBidderAuctionUsecase],
})
export class GetBidderAuctionModule {}
