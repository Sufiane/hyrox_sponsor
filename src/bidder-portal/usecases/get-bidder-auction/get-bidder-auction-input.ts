import type { AuctionId } from '../../../common/ids';

export type GetBidderAuctionInput = {
  auctionId: AuctionId;
  bidderToken: string | undefined;
};
