import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { createStaffBibApi } from './staff-bib-api.ts';
import type { StaffBibApi } from './staff-bib-api.ts';
import { staffSession } from './staff-session.svelte.ts';

export function authedStaffBibApi(): StaffBibApi {
  return createStaffBibApi(
    import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    createAuthedFetch({ session: staffSession }),
  );
}
