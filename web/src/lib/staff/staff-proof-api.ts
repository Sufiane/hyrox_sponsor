import { sendJson, sendNoContent } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { AwaitingReviewResult, ProofMediaAccess } from './staff-proof-types.ts';

export interface StaffProofApi {
  listAwaitingReview(): Promise<ApiResult<AwaitingReviewResult>>;
  getMediaUrl(auctionId: string): Promise<ApiResult<ProofMediaAccess>>;
  approve(auctionId: string, reviewedMediaKey: string): Promise<ApiResult<undefined>>;
  reject(auctionId: string, reviewedMediaKey: string, reason: string): Promise<ApiResult<undefined>>;
}

function jsonPost(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function createStaffProofApi(baseUrl: string, authedFetch: typeof fetch): StaffProofApi {
  const auctionPath = (auctionId: string): string => `${baseUrl}/staff/proofs/${encodeURIComponent(auctionId)}`;

  return {
    listAwaitingReview(): Promise<ApiResult<AwaitingReviewResult>> {
      return sendJson(authedFetch, `${baseUrl}/staff/proofs/awaiting-review`, { method: 'GET' });
    },

    getMediaUrl(auctionId: string): Promise<ApiResult<ProofMediaAccess>> {
      return sendJson(authedFetch, `${auctionPath(auctionId)}/media-url`, { method: 'GET' });
    },

    approve(auctionId: string, reviewedMediaKey: string): Promise<ApiResult<undefined>> {
      return sendNoContent(authedFetch, `${auctionPath(auctionId)}/approve`, jsonPost({ reviewedMediaKey }));
    },

    reject(auctionId: string, reviewedMediaKey: string, reason: string): Promise<ApiResult<undefined>> {
      return sendNoContent(authedFetch, `${auctionPath(auctionId)}/reject`, jsonPost({ reviewedMediaKey, reason }));
    },
  };
}
