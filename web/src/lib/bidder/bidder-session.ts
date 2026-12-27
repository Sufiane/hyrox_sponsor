import { createBidderApi } from './bidder-api.ts';
import type { BidderApi } from './bidder-api.ts';
import { createBidderTokenStore } from './bidder-token-store.ts';
import type { BidderTokenStore, TokenStorage } from './bidder-token-store.ts';
import { createStripeLoader } from './stripe-loader.ts';
import type { StripeLoader } from './stripe-loader.ts';

export interface BidderSession {
  api: BidderApi;
  tokenStore: BidderTokenStore;
  stripeLoader: StripeLoader;
  baseUrl: string;
  storage: TokenStorage | null;
}

export function createBrowserBidderSession(): BidderSession {
  const baseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';
  const storage = typeof sessionStorage === 'undefined' ? null : sessionStorage;

  return {
    api: createBidderApi(baseUrl, fetch),
    tokenStore: createBidderTokenStore(storage, () => Date.now()),
    stripeLoader: createStripeLoader(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY),
    baseUrl,
    storage,
  };
}
