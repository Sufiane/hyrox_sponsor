import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { session } from '../auth/session.svelte.ts';
import { createProofApi } from './proof-api.ts';
import type { ProofApi } from './proof-api.ts';

export function authedProofApi(): ProofApi {
  return createProofApi(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000', createAuthedFetch({ session }));
}
