import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { createStaffRaceApi } from './staff-race-api.ts';
import type { StaffRaceApi } from './staff-race-api.ts';
import { staffSession } from './staff-session.svelte.ts';

export function authedStaffRaceApi(): StaffRaceApi {
  return createStaffRaceApi(
    import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    createAuthedFetch({ session: staffSession }),
  );
}
