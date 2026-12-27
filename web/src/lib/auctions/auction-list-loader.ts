import type { PublicAuctionListJson } from '@hyrox-sponsor/shared/public-auction';
import { parseAuctionListParams } from './auction-list-url.ts';
import type { AuctionListParams, PublicAuctionApi } from './public-auction-api.ts';

export type AuctionListStatus = 'ok' | 'rate_limited' | 'invalid' | 'unavailable';

export interface AuctionListData {
  params: AuctionListParams;
  status: AuctionListStatus;
  page: PublicAuctionListJson | null;
}

function statusFor(httpStatus: number): AuctionListStatus {
  if (httpStatus === 429) {
    return 'rate_limited';
  }

  if (httpStatus === 400) {
    return 'invalid';
  }

  return 'unavailable';
}

export async function loadAuctionList(
  api: Pick<PublicAuctionApi, 'list'>,
  search: URLSearchParams,
): Promise<AuctionListData> {
  const params = parseAuctionListParams(search);
  const result = await api.list(params);

  if (result.ok) {
    return { params, status: 'ok', page: result.value };
  }

  return { params, status: statusFor(result.status), page: null };
}
