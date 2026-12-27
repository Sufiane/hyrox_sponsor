import { createPublicAuctionApi } from './public-auction-api.ts';
import type { PublicAuctionApi } from './public-auction-api.ts';

export function publicAuctionApi(fetchImpl: typeof fetch, clientIp: string | null): PublicAuctionApi {
  return createPublicAuctionApi({
    baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    fetchImpl,
    clientIp,
  });
}
