import { sendJson, sendNoContent } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { BlockedPayoutListResult } from './staff-blocked-payout-types.ts';

export interface StaffBlockedPayoutApi {
  listBlocked(): Promise<ApiResult<BlockedPayoutListResult>>;
  nudge(raceEntryId: string): Promise<ApiResult<undefined>>;
}

export function createStaffBlockedPayoutApi(baseUrl: string, authedFetch: typeof fetch): StaffBlockedPayoutApi {
  return {
    listBlocked(): Promise<ApiResult<BlockedPayoutListResult>> {
      return sendJson(authedFetch, `${baseUrl}/staff/blocked-payouts`, { method: 'GET' });
    },

    nudge(raceEntryId: string): Promise<ApiResult<undefined>> {
      return sendNoContent(authedFetch, `${baseUrl}/staff/blocked-payouts/${encodeURIComponent(raceEntryId)}/nudge`, {
        method: 'POST',
      });
    },
  };
}
