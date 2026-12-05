import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';

export type ProofReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type ProofMediaKind = 'PHOTO' | 'VIDEO';

export interface OwnProofSubmission {
  status: ProofReviewStatus;
  kind: ProofMediaKind;
  submittedAt: string;
  rejectionReason: string | null;
}

export interface OwnProof {
  auctionId: string;
  zone: BodyZone;
  raceName: string;
  raceDate: string;
  proofDeadlineAt: string;
  proof: OwnProofSubmission | null;
}

export interface UploadTicket {
  key: string;
  url: string;
  fields: Record<string, string>;
  expiresAt: string;
}

export interface ConfirmProofResponse {
  status: 'PENDING';
  submittedAt: string;
}
