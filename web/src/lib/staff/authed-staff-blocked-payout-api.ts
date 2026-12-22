import { createAuthedFetch } from '../auth/authed-fetch.ts';
import { createStaffBlockedPayoutApi } from './staff-blocked-payout-api.ts';
import type { StaffBlockedPayoutApi } from './staff-blocked-payout-api.ts';
import { staffSession } from './staff-session.svelte.ts';

export function authedStaffBlockedPayoutApi(): StaffBlockedPayoutApi {
  return createStaffBlockedPayoutApi(
    import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    createAuthedFetch({ session: staffSession }),
  );
}
