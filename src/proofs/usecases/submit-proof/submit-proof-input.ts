import type { AthleteId, AuctionId } from '../../../common/ids';
import type { SponsorshipProofKey } from '../../../common/sponsorship-proof-key';

export type RequestProofUploadInput = {
  athleteId: AthleteId;
  auctionId: AuctionId;
  contentType: string;
  sizeBytes: number;
};

export type RequestProofUploadOutput = {
  key: SponsorshipProofKey;
  url: string;
  fields: Record<string, string>;
  expiresAt: Date;
};

export type ConfirmProofInput = {
  athleteId: AthleteId;
  auctionId: AuctionId;
  key: string;
};

export type ConfirmProofOutput = { status: 'PENDING'; submittedAt: Date };
