import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { createStaffProofApi } from './staff-proof-api.ts';
import type { StaffProofApi } from './staff-proof-api.ts';
import { staffSession } from './staff-session.svelte.ts';

export function authedStaffProofApi(): StaffProofApi {
  return createStaffProofApi(
    import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    createAuthedFetch({ session: staffSession }),
  );
}
