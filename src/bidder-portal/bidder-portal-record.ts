import type {
  AuctionOutcome,
  AuctionStatus,
  BidStatus,
  DisputeStatus,
  ProofMediaKind,
  ProofReviewStatus,
} from '@prisma/client';
import type { Cents } from '../common/money';
import type { AthleteId, AuctionId, BidderId, BidId, RaceId } from '../common/ids';

export type PortalBidStatus = Exclude<BidStatus, 'WITHDRAWN'>;

export type PortalBid = { id: BidId; amountCents: Cents; placedAt: Date; status: PortalBidStatus };

export type BidderAuth = { id: BidderId; tokenVersion: number };

export type BidderAuctionRecord = {
  auctionId: AuctionId;
  zone: string;
  status: AuctionStatus;
  outcome: AuctionOutcome;
  closeAt: Date;
  athlete: { id: AthleteId; name: string };
  race: { id: RaceId; name: string; date: Date };
  myBids: PortalBid[];
  standingAmountCents: Cents | null;
  proofReviewStatus: ProofReviewStatus | null;
  latestDisputeStatus: DisputeStatus | null;
};

export type PortalProofRecord = {
  reviewStatus: ProofReviewStatus;
  submittedAt: Date;
  reviewedAt: Date | null;
  mediaKind: ProofMediaKind;
};
