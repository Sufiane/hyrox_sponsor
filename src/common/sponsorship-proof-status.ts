export const SPONSORSHIP_PROOF_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;

export type SponsorshipProofStatusCode = (typeof SPONSORSHIP_PROOF_STATUS)[keyof typeof SPONSORSHIP_PROOF_STATUS];
