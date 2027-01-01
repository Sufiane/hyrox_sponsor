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

export interface RecoveryRequestResponse {
  status: 'recovery_pending';
}

export interface BidderApi {
  createSetupIntent(email: string, token: string | null): Promise<ApiResult<SetupIntentResponse>>;
  reissueToken(setupIntentClientSecret: string, token: string | null): Promise<ApiResult<BidderTokenResponse>>;
  requestRecovery(email: string): Promise<ApiResult<RecoveryRequestResponse>>;
  redeemRecovery(token: string): Promise<ApiResult<BidderTokenResponse>>;
  exportData(token: string): Promise<Response>;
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

    requestRecovery(email: string): Promise<ApiResult<RecoveryRequestResponse>> {
      return sendJson(fetchImpl, `${baseUrl}/bidders/recovery-requests`, {
        method: 'POST',
        headers: bidderHeaders(null),
        body: JSON.stringify({ email }),
      });
    },

    redeemRecovery(token: string): Promise<ApiResult<BidderTokenResponse>> {
      return sendJson(fetchImpl, `${baseUrl}/bidders/recovery-redemptions`, {
        method: 'POST',
        headers: bidderHeaders(null),
        body: JSON.stringify({ token }),
      });
    },

    exportData(token: string): Promise<Response> {
      return fetchImpl(`${baseUrl}/bidders/me/export`, { method: 'GET', headers: bidderHeaders(token) });
    },
  };
}
