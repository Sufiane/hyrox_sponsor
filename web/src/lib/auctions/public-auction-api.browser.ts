import { createPublicAuctionApi } from './public-auction-api.ts';
import type { PublicAuctionApi } from './public-auction-api.ts';

export function browserPublicAuctionApi(): PublicAuctionApi {
  return createPublicAuctionApi({ baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000' });
}
