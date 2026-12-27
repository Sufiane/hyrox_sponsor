import { loadAuctionList } from '../../lib/auctions/auction-list-loader.ts';
import { publicAuctionApi } from '../../lib/auctions/public-auction-api.server.ts';
import { resolveClientIp } from '../../lib/server/client-ip.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ fetch, url, getClientAddress }) =>
  loadAuctionList(publicAuctionApi(fetch, resolveClientIp(getClientAddress)), url.searchParams);
