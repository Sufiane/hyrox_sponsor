import { loadAuctionDetail } from '../../../lib/auctions/auction-detail-loader.ts';
import { publicAuctionApi } from '../../../lib/auctions/public-auction-api.server.ts';
import { resolveClientIp } from '../../../lib/server/client-ip.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ fetch, params, getClientAddress }) =>
  loadAuctionDetail(publicAuctionApi(fetch, resolveClientIp(getClientAddress)), params.auctionId);
