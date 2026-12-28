import { sendJson, sendNoContent } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { AwaitingResultResult, StaffResultDetail } from './staff-result-types.ts';

export interface StaffResultApi {
  listAwaitingReview(): Promise<ApiResult<AwaitingResultResult>>;
  getDetail(raceResultId: string): Promise<ApiResult<StaffResultDetail>>;
  approve(raceResultId: string, submittedAt: string): Promise<ApiResult<undefined>>;
  reject(raceResultId: string, submittedAt: string, reason: string): Promise<ApiResult<undefined>>;
}

function jsonPost(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function createStaffResultApi(baseUrl: string, authedFetch: typeof fetch): StaffResultApi {
  const resultPath = (raceResultId: string): string =>
    `${baseUrl}/staff/race-results/${encodeURIComponent(raceResultId)}`;

  return {
    listAwaitingReview(): Promise<ApiResult<AwaitingResultResult>> {
      return sendJson(authedFetch, `${baseUrl}/staff/race-results`, { method: 'GET' });
    },

    getDetail(raceResultId: string): Promise<ApiResult<StaffResultDetail>> {
      return sendJson(authedFetch, resultPath(raceResultId), { method: 'GET' });
    },

    approve(raceResultId: string, submittedAt: string): Promise<ApiResult<undefined>> {
      return sendNoContent(authedFetch, `${resultPath(raceResultId)}/approve`, jsonPost({ submittedAt }));
    },

    reject(raceResultId: string, submittedAt: string, reason: string): Promise<ApiResult<undefined>> {
      return sendNoContent(authedFetch, `${resultPath(raceResultId)}/reject`, jsonPost({ submittedAt, reason }));
    },
  };
}
