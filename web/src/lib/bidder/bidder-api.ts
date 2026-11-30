import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export interface SetupIntentResponse {
  clientSecret: string;
  bidderToken: string;
  bidderTokenExpiresAt: string;
}

export interface BidderTokenResponse {
  bidderToken: string;
  bidderTokenExpiresAt: string;
}

export interface BidderApi {
  createSetupIntent(email: string, token: string | null): Promise<ApiResult<SetupIntentResponse>>;
  reissueToken(setupIntentClientSecret: string, token: string | null): Promise<ApiResult<BidderTokenResponse>>;
}

function bidderHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };

  if (token != null) {
    headers['x-bidder-token'] = token;
  }

  return headers;
}

export function createBidderApi(baseUrl: string, fetchImpl: typeof fetch): BidderApi {
  return {
    createSetupIntent(email: string, token: string | null): Promise<ApiResult<SetupIntentResponse>> {
      return sendJson(fetchImpl, `${baseUrl}/bidders/setup-intents`, {
        method: 'POST',
        headers: bidderHeaders(token),
        body: JSON.stringify({ email }),
      });
    },

    reissueToken(setupIntentClientSecret: string, token: string | null): Promise<ApiResult<BidderTokenResponse>> {
      return sendJson(fetchImpl, `${baseUrl}/bidders/tokens`, {
        method: 'POST',
        headers: bidderHeaders(token),
        body: JSON.stringify({ setupIntentClientSecret }),
      });
    },
  };
}
