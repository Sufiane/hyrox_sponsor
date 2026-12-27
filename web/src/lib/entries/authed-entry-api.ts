import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { session } from '../auth/session.svelte.ts';
import { createEntryApi } from './entry-api.ts';
import type { EntryApi } from './entry-api.ts';
import { createVerificationApi } from './verification-api.ts';
import type { VerificationApi } from './verification-api.ts';

export const API_BASE_URL: string = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';

export function authedEntryApi(): EntryApi {
  return createEntryApi(API_BASE_URL, createAuthedFetch({ session }));
}

export function authedVerificationApi(): VerificationApi {
  return createVerificationApi(API_BASE_URL, createAuthedFetch({ session }));
}
