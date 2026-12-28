export type BibVerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

export interface StaffResultItem {
  raceResultId: string;
  athleteId: string;
  athleteName: string;
  raceName: string;
  raceDate: string;
  division: string;
  bibNumber: string | null;
  bibVerificationStatus: BibVerificationStatus;
  finishTimeSeconds: number;
  hasProofUrl: boolean;
  submittedAt: string;
}

export interface AwaitingResultResult {
  items: StaffResultItem[];
  pendingTotal: number;
}

export interface StaffResultDetail {
  raceResultId: string;
  athleteId: string;
  athleteName: string;
  raceName: string;
  raceDate: string;
  division: string;
  bibNumber: string | null;
  bibVerificationStatus: BibVerificationStatus;
  finishTimeSeconds: number;
  proofUrl: string | null;
  photoUrl: string;
  photoUrlExpiresAt: string;
  submittedAt: string;
}
