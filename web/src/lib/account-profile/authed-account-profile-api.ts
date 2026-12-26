import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { session } from '../auth/session.svelte.ts';
import { createAccountProfileApi } from './account-profile-api.ts';
import type { AccountProfileApi } from './account-profile-api.ts';

export function authedAccountProfileApi(): AccountProfileApi {
  return createAccountProfileApi(
    import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    createAuthedFetch({ session }),
  );
}
