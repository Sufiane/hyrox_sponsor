import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { session } from '../auth/session.svelte.ts';
import { createTrustApi } from './trust-api.ts';
import type { TrustApi } from './trust-api.ts';

export function authedTrustApi(): TrustApi {
  return createTrustApi(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000', createAuthedFetch({ session }));
}
