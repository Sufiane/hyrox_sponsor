import {
  BIDDER_BID_LIST_LIMIT,
  type BidderAuctionDetailJson,
  type BidderBidListJson,
} from '@hyrox-sponsor/shared/bidder-portal';
import { Injectable } from '@nestjs/common';
import type { AuctionId } from '../common/ids';
import { BidderAuthenticator } from './bidder-authenticator';
import { toBidderBidList } from './bidder-portal-mapper';
import { BidderPortalDb } from './bidder-portal.db';
import { GetBidderAuctionUsecase } from './usecases/get-bidder-auction/get-bidder-auction.usecase';

@Injectable()
export class BidderPortalService {
  constructor(
    private readonly db: BidderPortalDb,
    private readonly authenticator: BidderAuthenticator,
    private readonly getBidderAuction: GetBidderAuctionUsecase,
  ) {}

  async listBids(bidderToken: string | undefined): Promise<BidderBidListJson> {
    const id = await this.authenticator.authenticate(bidderToken);
    const records = await this.db.listBidderAuctionRows(id, BIDDER_BID_LIST_LIMIT + 1);

    return toBidderBidList(records, new Date());
  }

  getAuction(auctionId: AuctionId, bidderToken: string | undefined): Promise<BidderAuctionDetailJson> {
    return this.getBidderAuction.execute({ auctionId, bidderToken });
  }
}
