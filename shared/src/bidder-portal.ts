export const BIDDER_STANDINGS = [
  'leading',
  'pending_result',
  'outbid',
  'won',
  'lost',
  'refunded',
  'payment_failed',
] as const;
export type BidderStanding = (typeof BIDDER_STANDINGS)[number];

export const BIDDER_PROOF_STATES = ['none', 'pending', 'approved', 'rejected'] as const;
export type BidderProofState = (typeof BIDDER_PROOF_STATES)[number];

export const BIDDER_DISPUTE_STATES = ['disputed', 'under_arbitration', 'resolved_refunded', 'resolved_upheld'] as const;
export type BidderDisputeState = (typeof BIDDER_DISPUTE_STATES)[number];

export const BIDDER_BID_LIST_LIMIT = 100;
export const BIDDER_AUCTION_BID_LIMIT = 20;

export type BidderAuctionStatus = 'SCHEDULED' | 'OPEN' | 'CLOSED';

export type BidderAthleteJson = { id: string; displayName: string };

export type BidderBidItemJson = {
  auctionId: string;
  zone: string;
  auctionStatus: BidderAuctionStatus;
  closeAt: string;
  athlete: BidderAthleteJson;
  race: { id: string; name: string; date: string };
  myBidCents: number;
  currentBidCents: number | null;
  standing: BidderStanding;
  proofState: BidderProofState | null;
  disputeState: BidderDisputeState | null;
};

export type BidderBidListJson = { items: BidderBidItemJson[]; truncated: boolean; serverNow: string };

export type BidderMyBidJson = {
  amountCents: number;
  placedAt: string;
  status: 'LEADING' | 'OUTBID' | 'WON' | 'LOST' | 'PAYMENT_FAILED';
};

export type BidderProofJson = {
  state: BidderProofState;
  submittedAt: string | null;
  reviewedAt: string | null;
  mediaKind: 'PHOTO' | 'VIDEO' | null;
  deadlineAt: string | null;
};

export type BidderDisputeJson = {
  state: BidderDisputeState;
  raisedAt: string;
  resolvedAt: string | null;
  canRaise: boolean;
};

export type BidderAuctionDetailJson = {
  auctionId: string;
  zone: string;
  auctionStatus: BidderAuctionStatus;
  closeAt: string;
  athlete: BidderAthleteJson;
  race: { id: string; name: string; location: string; date: string };
  standing: BidderStanding;
  currentBidCents: number | null;
  myBids: BidderMyBidJson[];
  proof: BidderProofJson | null;
  dispute: BidderDisputeJson | null;
  canRaiseDispute: boolean;
  serverNow: string;
};
