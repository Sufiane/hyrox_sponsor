import type { BidderAuctionDetailJson, BidderBidListJson } from '@hyrox-sponsor/shared/bidder-portal';
import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export const TOKEN_REQUIRED: ApiResult<never> = { ok: false, status: 401, code: 'bidder_token_required' };

export interface BidderPortalApi {
  listBids(token: string | null): Promise<ApiResult<BidderBidListJson>>;
  getAuction(auctionId: string, token: string | null): Promise<ApiResult<BidderAuctionDetailJson>>;
}

export function createBidderPortalApi(baseUrl: string, fetchImpl: typeof fetch): BidderPortalApi {
  return {
    async listBids(token: string | null): Promise<ApiResult<BidderBidListJson>> {
      if (token == null) {
        return TOKEN_REQUIRED;
      }

      return sendJson(fetchImpl, `${baseUrl}/bidders/me/bids`, { headers: { 'x-bidder-token': token } });
    },

    async getAuction(auctionId: string, token: string | null): Promise<ApiResult<BidderAuctionDetailJson>> {
      if (token == null) {
        return TOKEN_REQUIRED;
      }

      return sendJson(fetchImpl, `${baseUrl}/bidders/me/auctions/${encodeURIComponent(auctionId)}`, {
        headers: { 'x-bidder-token': token },
      });
    },
  };
}
