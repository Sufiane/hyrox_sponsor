import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { session } from '../auth/session.svelte.ts';
import { createPrivacyApi } from './privacy-api.ts';
import type { PrivacyApi } from './privacy-api.ts';

export function authedPrivacyApi(): PrivacyApi {
  return createPrivacyApi(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000', createAuthedFetch({ session }));
}
