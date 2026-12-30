import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import { TOKEN_REQUIRED } from './bidder-portal-api.ts';

export interface RaiseDisputeResponse {
  disputeId: string;
  auctionId: string;
  status: 'OPEN';
}

export interface DisputeApi {
  raiseDispute(auctionId: string, reason: string, token: string | null): Promise<ApiResult<RaiseDisputeResponse>>;
}

export function createDisputeApi(baseUrl: string, fetchImpl: typeof fetch): DisputeApi {
  return {
    async raiseDispute(
      auctionId: string,
      reason: string,
      token: string | null,
    ): Promise<ApiResult<RaiseDisputeResponse>> {
      if (token == null) {
        return TOKEN_REQUIRED;
      }

      return sendJson(fetchImpl, `${baseUrl}/auctions/${encodeURIComponent(auctionId)}/disputes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-bidder-token': token },
        body: JSON.stringify({ reason: reason.trim() }),
      });
    },
  };
}
