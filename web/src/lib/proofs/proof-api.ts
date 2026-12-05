import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { ConfirmProofResponse, OwnProof, UploadTicket } from './proof-types.ts';

export interface UploadRequest {
  contentType: string;
  sizeBytes: number;
}

export interface ProofApi {
  listOwn(): Promise<ApiResult<{ items: OwnProof[] }>>;
  requestUpload(auctionId: string, request: UploadRequest): Promise<ApiResult<UploadTicket>>;
  confirm(auctionId: string, key: string): Promise<ApiResult<ConfirmProofResponse>>;
}

function jsonPost(body: unknown): RequestInit {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function createProofApi(baseUrl: string, authedFetch: typeof fetch): ProofApi {
  const auctionPath = (auctionId: string): string =>
    `${baseUrl}/athlete/auctions/${encodeURIComponent(auctionId)}/proof`;

  return {
    listOwn(): Promise<ApiResult<{ items: OwnProof[] }>> {
      return sendJson(authedFetch, `${baseUrl}/athlete/proofs`, { method: 'GET' });
    },

    requestUpload(auctionId, request): Promise<ApiResult<UploadTicket>> {
      return sendJson(authedFetch, `${auctionPath(auctionId)}/upload-url`, jsonPost(request));
    },

    confirm(auctionId, key): Promise<ApiResult<ConfirmProofResponse>> {
      return sendJson(authedFetch, auctionPath(auctionId), jsonPost({ key }));
    },
  };
}
