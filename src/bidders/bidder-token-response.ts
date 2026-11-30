import type { BidderToken } from '../common/bidder-token';
import type { ReissueBidderTokenResult } from './usecases/reissue-bidder-token/reissue-bidder-token.usecase';

export type BidderTokenResponse = {
  bidderToken: BidderToken;
  bidderTokenExpiresAt: string;
};

export function toBidderTokenResponse(result: ReissueBidderTokenResult): BidderTokenResponse {
  return {
    bidderToken: result.bidderToken,
    bidderTokenExpiresAt: result.bidderTokenExpiresAt.toISOString(),
  };
}
