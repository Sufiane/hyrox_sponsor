import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { VerificationView } from './entry-types.ts';

export interface VerificationApi {
  getVerification(raceEntryId: string): Promise<ApiResult<VerificationView>>;
}

export function createVerificationApi(baseUrl: string, authedFetch: typeof fetch): VerificationApi {
  return {
    getVerification(raceEntryId): Promise<ApiResult<VerificationView>> {
      return sendJson(authedFetch, `${baseUrl}/race-entries/${encodeURIComponent(raceEntryId)}/verification`, {
        method: 'GET',
      });
    },
  };
}
