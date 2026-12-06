import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';

export interface StaffProofItem {
  auctionId: string;
  athleteId: string;
  athleteName: string;
  raceName: string;
  raceDate: string;
  zone: BodyZone;
  bibNumber: string | null;
  mediaKey: string;
  mediaKind: 'PHOTO' | 'VIDEO';
  contentType: string;
  sizeBytes: number;
  submittedAt: string;
  proofDeadlineAt: string;
}

export interface AwaitingReviewResult {
  items: StaffProofItem[];
  pendingTotal: number;
}

export interface ProofMediaAccess {
  url: string;
  expiresAt: string;
  mediaKey: string;
  mediaKind: 'PHOTO' | 'VIDEO';
  contentType: string;
}
