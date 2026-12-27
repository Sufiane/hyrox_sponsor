import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import { PUBLIC_AUCTION_STATUS_FILTERS } from '@hyrox-sponsor/shared/public-auction';
import type { AuctionListParams } from './public-auction-api.ts';

const MAX_ID_LENGTH = 64;
const MAX_CURSOR_LENGTH = 200;

function boundedOrUndefined(value: string | null, maxLength: number): string | undefined {
  if (value == null || value === '' || value.length > maxLength) {
    return undefined;
  }

  return value;
}

export function parseAuctionListParams(search: URLSearchParams): AuctionListParams {
  const params: AuctionListParams = {};
  const raceId = boundedOrUndefined(search.get('raceId'), MAX_ID_LENGTH);
  const athleteId = boundedOrUndefined(search.get('athleteId'), MAX_ID_LENGTH);
  const cursor = boundedOrUndefined(search.get('cursor'), MAX_CURSOR_LENGTH);
  const zone = BODY_ZONES.find((candidate) => candidate === search.get('zone'));
  const status = PUBLIC_AUCTION_STATUS_FILTERS.find((candidate) => candidate === search.get('status'));

  if (raceId != null) {
    params.raceId = raceId;
  }

  if (athleteId != null) {
    params.athleteId = athleteId;
  }

  if (zone != null) {
    params.zone = zone;
  }

  if (status != null) {
    params.status = status;
  }

  if (cursor != null) {
    params.cursor = cursor;
  }

  return params;
}

export function auctionListHref(params: AuctionListParams): string {
  const query = new URLSearchParams();

  for (const key of ['raceId', 'athleteId', 'zone', 'status', 'cursor'] as const) {
    const value = params[key];

    if (value != null) {
      query.set(key, value);
    }
  }

  const queryString = query.toString();

  return queryString === '' ? '/auctions' : `/auctions?${queryString}`;
}
