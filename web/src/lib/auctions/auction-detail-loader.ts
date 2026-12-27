import { error } from '@sveltejs/kit';
import type { PublicAuctionDetailJson } from '@hyrox-sponsor/shared/public-auction';
import type { PublicAuctionApi } from './public-auction-api.ts';

export async function loadAuctionDetail(
  api: Pick<PublicAuctionApi, 'get'>,
  auctionId: string,
): Promise<PublicAuctionDetailJson> {
  const result = await api.get(auctionId);

  if (result.ok) {
    return result.value;
  }

  if (result.status === 404 || result.status === 400) {
    error(404, 'Not found');
  }

  error(502, 'Auction is unavailable right now');
}
