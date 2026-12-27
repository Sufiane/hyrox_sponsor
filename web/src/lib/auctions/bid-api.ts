import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export interface PlaceBidResponse {
  bidId: string;
  auctionId: string;
  amountCents: number;
  status: 'LEADING';
  placedAt: string;
  closeAt: string;
  minimumNextBidCents: number;
}

export interface PlaceBidInput {
  auctionId: string;
  amountCents: number;
  token: string;
  fallbackTosVersion: string | null;
}

export interface BidApi {
  placeBid(input: PlaceBidInput): Promise<ApiResult<PlaceBidResponse>>;
}

function isPlaceBidResponse(value: unknown): value is PlaceBidResponse {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;

  return (
    typeof record.bidId === 'string' &&
    typeof record.auctionId === 'string' &&
    typeof record.amountCents === 'number' &&
    record.status === 'LEADING' &&
    typeof record.placedAt === 'string' &&
    typeof record.closeAt === 'string' &&
    typeof record.minimumNextBidCents === 'number'
  );
}

export function createBidApi(baseUrl: string, fetchImpl: typeof fetch): BidApi {
  return {
    async placeBid(input: PlaceBidInput): Promise<ApiResult<PlaceBidResponse>> {
      const body: Record<string, unknown> = { amountCents: input.amountCents };

      if (input.fallbackTosVersion != null) {
        body.fallbackTosVersion = input.fallbackTosVersion;
      }

      const result = await sendJson<unknown>(
        fetchImpl,
        `${baseUrl}/auctions/${encodeURIComponent(input.auctionId)}/bids`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-bidder-token': input.token },
          body: JSON.stringify(body),
        },
      );

      if (!result.ok) {
        return result;
      }

      return isPlaceBidResponse(result.value)
        ? { ok: true, value: result.value }
        : { ok: false, status: 502, code: 'request_failed' };
    },
  };
}
