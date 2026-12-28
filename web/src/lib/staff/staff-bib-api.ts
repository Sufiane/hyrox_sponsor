import { sendJson, sendNoContent } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { AwaitingBibResult, BibDocumentAccess } from './staff-bib-types.ts';

export interface StaffBibApi {
  listAwaitingReview(): Promise<ApiResult<AwaitingBibResult>>;
  getDocumentUrl(raceEntryId: string): Promise<ApiResult<BibDocumentAccess>>;
  approve(raceEntryId: string, reviewedDocumentKey: string): Promise<ApiResult<undefined>>;
  reject(raceEntryId: string, reviewedDocumentKey: string, reason: string): Promise<ApiResult<undefined>>;
}

function jsonPost(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function createStaffBibApi(baseUrl: string, authedFetch: typeof fetch): StaffBibApi {
  const entryPath = (raceEntryId: string): string => `${baseUrl}/staff/race-entries/${encodeURIComponent(raceEntryId)}`;

  return {
    listAwaitingReview(): Promise<ApiResult<AwaitingBibResult>> {
      return sendJson(authedFetch, `${baseUrl}/staff/race-entries/awaiting-review`, { method: 'GET' });
    },

    getDocumentUrl(raceEntryId: string): Promise<ApiResult<BibDocumentAccess>> {
      return sendJson(authedFetch, `${entryPath(raceEntryId)}/verification-document-url`, { method: 'GET' });
    },

    approve(raceEntryId: string, reviewedDocumentKey: string): Promise<ApiResult<undefined>> {
      return sendNoContent(
        authedFetch,
        `${entryPath(raceEntryId)}/verification/approve`,
        jsonPost({ reviewedDocumentKey }),
      );
    },

    reject(raceEntryId: string, reviewedDocumentKey: string, reason: string): Promise<ApiResult<undefined>> {
      return sendNoContent(
        authedFetch,
        `${entryPath(raceEntryId)}/verification/reject`,
        jsonPost({ reviewedDocumentKey, reason }),
      );
    },
  };
}
