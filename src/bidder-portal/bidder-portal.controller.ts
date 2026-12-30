import type { BidderAuctionDetailJson, BidderBidListJson } from '@hyrox-sponsor/shared/bidder-portal';
import { Controller, Get, Header, Headers, Param } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { BidderAuctionParamsDto } from './dto/bidder-auction-params.dto';
import { BidderPortalService } from './bidder-portal.service';

const LIST_BIDS_LIMIT = { default: { limit: 30, ttl: 60_000 } };
const GET_AUCTION_LIMIT = { default: { limit: 60, ttl: 60_000 } };

@Controller('bidders/me')
export class BidderPortalController {
  constructor(private readonly service: BidderPortalService) {}

  @Get('bids')
  @Header('Cache-Control', 'no-store')
  @Throttle(LIST_BIDS_LIMIT)
  listBids(@Headers('x-bidder-token') bidderToken: string | undefined): Promise<BidderBidListJson> {
    return this.service.listBids(bidderToken);
  }

  @Get('auctions/:auctionId')
  @Header('Cache-Control', 'no-store')
  @Throttle(GET_AUCTION_LIMIT)
  getAuction(
    @Param() params: BidderAuctionParamsDto,
    @Headers('x-bidder-token') bidderToken: string | undefined,
  ): Promise<BidderAuctionDetailJson> {
    return this.service.getAuction(params.auctionId, bidderToken);
  }
}
