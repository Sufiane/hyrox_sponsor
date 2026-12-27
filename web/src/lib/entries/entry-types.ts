import type { BibVerificationStatus } from '../results/results-types.ts';

export interface LogEntryInput {
  name: string;
  location: string;
  date: string;
  timezone: string;
  division: string;
}

export interface LoggedEntry {
  id: string;
}

export interface VerificationView {
  verificationStatus: BibVerificationStatus;
  bibNumber: string | null;
  hasDocument: boolean;
  rejectionReason: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}

export interface UploadedDocument {
  raceEntryId: string;
  verificationStatus: 'PENDING';
  submittedAt: string;
}

export const MAX_DOCUMENT_BYTES = 10_485_760;
export const DOCUMENT_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const MAX_BIB_LENGTH = 20;
