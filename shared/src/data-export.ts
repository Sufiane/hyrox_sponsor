import type { BodyZone } from './body-zone.ts';

export const DATA_EXPORT_SCHEMA_VERSION = 1 as const;

export type AthleteExportProfile = {
  id: string;
  name: string;
  email: string;
  country: string | null;
  countryPublic: boolean;
  isAdult: boolean;
  adultAttestedAt: string | null;
  tosAcceptedAt: string | null;
  tosVersion: string | null;
  strikeCount: number;
  isBanned: boolean;
  bannedAt: string | null;
  banReason: string | null;
  lifetimeSponsorshipCents: number;
  createdAt: string;
};

export type AthleteExportVerificationState = {
  emailVerifiedAt: string | null;
  stripeConnectAccountId: string | null;
  stripeConnectDetailsSubmitted: boolean;
  stripeConnectPayoutsEnabled: boolean;
};

export type AthleteExportZoneFloorPrice = { zone: BodyZone; floorPriceCents: number };

export type AthleteExportRaceEntry = {
  id: string;
  raceName: string;
  raceDate: string;
  raceLocation: string;
  division: string;
  bibNumber: string | null;
  verificationStatus: string;
  verificationSubmittedAt: string | null;
  verifiedAt: string | null;
  verificationRejectionReason: string | null;
  documentUrl: string | null;
  createdAt: string;
};

export type AthleteExportRaceResult = {
  raceEntryId: string;
  finishTimeSeconds: number;
  status: string;
  proofUrl: string | null;
  proofPhotoUrl: string | null;
  rejectionReason: string | null;
  submittedAt: string;
  reviewedAt: string | null;
};

export type AthleteExportBid = { amountCents: number; placedAt: string; status: string };

export type AthleteExportSponsorshipProof = {
  mediaKind: string;
  mediaUrl: string | null;
  submittedAt: string;
  reviewStatus: string;
  rejectionReason: string | null;
  reviewedAt: string | null;
};

export type AthleteExportAuction = {
  id: string;
  raceEntryId: string;
  zone: BodyZone;
  floorPriceCents: number;
  openAt: string;
  closeAt: string;
  proofDeadlineAt: string | null;
  status: string;
  outcome: string;
  commissionCents: number | null;
  processingFeeCents: number | null;
  paidOutAt: string | null;
  bids: AthleteExportBid[];
  sponsorshipProof: AthleteExportSponsorshipProof | null;
};

export type AthleteExportDispute = {
  id: string;
  auctionId: string;
  reason: string;
  status: string;
  resolutionNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export type AthleteExportStrike = {
  id: string;
  reason: string;
  triggeringAuctionId: string | null;
  excludedFromCount: boolean | null;
  reversedAt: string | null;
  createdAt: string;
};

export type AthleteExportJson = {
  schemaVersion: typeof DATA_EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  urlsExpireAt: string;
  profile: AthleteExportProfile;
  verificationState: AthleteExportVerificationState;
  zoneFloorPrices: AthleteExportZoneFloorPrice[];
  raceEntries: AthleteExportRaceEntry[];
  raceResults: AthleteExportRaceResult[];
  auctions: AthleteExportAuction[];
  disputes: AthleteExportDispute[];
  strikes: AthleteExportStrike[];
};

export type BidderExportProfile = {
  email: string;
  cardBrand: string | null;
  cardLast4: string | null;
  createdAt: string;
};

export type BidderExportBid = {
  auctionId: string;
  zone: BodyZone;
  athleteName: string;
  amountCents: number;
  placedAt: string;
  status: string;
};

export type BidderExportEscrowTransaction = {
  auctionId: string;
  type: string;
  amountCents: number;
  captureBefore: string | null;
  createdAt: string;
};

export type BidderExportDispute = {
  id: string;
  auctionId: string;
  reason: string;
  status: string;
  resolutionNotes: string | null;
  createdAt: string;
  resolvedAt: string | null;
};

export type BidderExportJson = {
  schemaVersion: typeof DATA_EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  profile: BidderExportProfile;
  bids: BidderExportBid[];
  escrowTransactions: BidderExportEscrowTransaction[];
  disputes: BidderExportDispute[];
};
