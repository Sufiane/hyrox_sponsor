import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { createStaffResultApi } from './staff-result-api.ts';
import type { StaffResultApi } from './staff-result-api.ts';
import { staffSession } from './staff-session.svelte.ts';

export function authedStaffResultApi(): StaffResultApi {
  return createStaffResultApi(
    import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    createAuthedFetch({ session: staffSession }),
  );
}
