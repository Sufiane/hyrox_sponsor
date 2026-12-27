import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import { PUBLIC_AUCTION_STATUSES, PUBLIC_ZONE_STATES } from '@hyrox-sponsor/shared/public-auction';
import type {
  PublicAuctionDetailJson,
  PublicAuctionListJson,
  PublicAuctionStatusFilter,
  PublicAuctionSummaryJson,
  PublicBidHistoryItemJson,
} from '@hyrox-sponsor/shared/public-auction';
import { REQUEST_FAILED, sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export interface AuctionListParams {
  raceId?: string;
  athleteId?: string;
  zone?: string;
  status?: PublicAuctionStatusFilter;
  limit?: number;
  cursor?: string;
}

export interface PublicAuctionApi {
  list(params: AuctionListParams): Promise<ApiResult<PublicAuctionListJson>>;
  get(auctionId: string): Promise<ApiResult<PublicAuctionDetailJson>>;
}

export interface PublicAuctionApiOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  clientIp?: string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isNullableNumber(value: unknown): boolean {
  return value === null || typeof value === 'number';
}

function isSummary(value: unknown): value is PublicAuctionSummaryJson {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.zone === 'string' &&
    (BODY_ZONES as readonly string[]).includes(value.zone) &&
    (PUBLIC_ZONE_STATES as readonly unknown[]).includes(value.state) &&
    (PUBLIC_AUCTION_STATUSES as readonly unknown[]).includes(value.status) &&
    typeof value.openAt === 'string' &&
    typeof value.closeAt === 'string' &&
    typeof value.floorPriceCents === 'number' &&
    isNullableNumber(value.currentBidCents) &&
    typeof value.bidCount === 'number' &&
    isNullableNumber(value.minNextBidCents) &&
    isRecord(value.athlete) &&
    typeof value.athlete.id === 'string' &&
    typeof value.athlete.displayName === 'string' &&
    (value.athlete.country === null || typeof value.athlete.country === 'string') &&
    isRecord(value.race) &&
    typeof value.race.id === 'string' &&
    typeof value.race.name === 'string' &&
    typeof value.race.location === 'string' &&
    typeof value.race.date === 'string' &&
    typeof value.race.timezone === 'string' &&
    typeof value.race.division === 'string'
  );
}

function isBid(value: unknown): value is PublicBidHistoryItemJson {
  return (
    isRecord(value) &&
    typeof value.amountCents === 'number' &&
    typeof value.placedAt === 'string' &&
    typeof value.bidderLabel === 'string' &&
    typeof value.leading === 'boolean'
  );
}

function isDetail(value: unknown): value is PublicAuctionDetailJson {
  return (
    isSummary(value) &&
    Array.isArray((value as Record<string, unknown>).bids) &&
    ((value as Record<string, unknown>).bids as unknown[]).every(isBid) &&
    typeof (value as Record<string, unknown>).bidsTruncated === 'boolean' &&
    typeof (value as Record<string, unknown>).serverNow === 'string'
  );
}

function isList(value: unknown): value is PublicAuctionListJson {
  return (
    isRecord(value) &&
    Array.isArray(value.items) &&
    value.items.every(isSummary) &&
    (value.nextCursor === null || typeof value.nextCursor === 'string') &&
    typeof value.serverNow === 'string'
  );
}

function toQueryString(params: AuctionListParams): string {
  const query = new URLSearchParams();

  for (const [key, value] of Object.entries(params)) {
    if (value != null) {
      query.set(key, String(value));
    }
  }

  return query.toString();
}

export function createPublicAuctionApi(options: PublicAuctionApiOptions): PublicAuctionApi {
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = options.clientIp == null ? {} : { 'X-Forwarded-For': options.clientIp };

  return {
    async list(params: AuctionListParams): Promise<ApiResult<PublicAuctionListJson>> {
      const queryString = toQueryString(params);
      const url = `${options.baseUrl}/public/auctions${queryString === '' ? '' : `?${queryString}`}`;
      const result = await sendJson<unknown>(fetchImpl, url, { method: 'GET', headers });

      if (!result.ok) {
        return result;
      }

      return isList(result.value) ? { ok: true, value: result.value } : REQUEST_FAILED;
    },

    async get(auctionId: string): Promise<ApiResult<PublicAuctionDetailJson>> {
      const url = `${options.baseUrl}/public/auctions/${encodeURIComponent(auctionId)}`;
      const result = await sendJson<unknown>(fetchImpl, url, { method: 'GET', headers, cache: 'no-store' });

      if (!result.ok) {
        return result;
      }

      return isDetail(result.value) ? { ok: true, value: result.value } : REQUEST_FAILED;
    },
  };
}
