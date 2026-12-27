export const PUBLIC_AUCTION_STATUSES = ['SCHEDULED', 'OPEN', 'CLOSED'] as const;
export type PublicAuctionStatus = (typeof PUBLIC_AUCTION_STATUSES)[number];

export const PUBLIC_AUCTION_STATUS_FILTERS = ['open', 'scheduled', 'closed'] as const;
export type PublicAuctionStatusFilter = (typeof PUBLIC_AUCTION_STATUS_FILTERS)[number];

export const PUBLIC_ZONE_STATES = ['available', 'held', 'sponsored'] as const;
export type PublicZoneState = (typeof PUBLIC_ZONE_STATES)[number];

export const DEFAULT_PUBLIC_AUCTION_LIMIT = 20;
export const MAX_PUBLIC_AUCTION_LIMIT = 50;
export const PUBLIC_BID_HISTORY_LIMIT = 50;

export type PublicAuctionAthleteJson = { id: string; displayName: string; country: string | null };

export type PublicAuctionRaceJson = {
  id: string;
  name: string;
  location: string;
  date: string;
  timezone: string;
  division: string;
};

export type PublicAuctionSummaryJson = {
  id: string;
  zone: string;
  state: PublicZoneState;
  status: PublicAuctionStatus;
  openAt: string;
  closeAt: string;
  floorPriceCents: number;
  currentBidCents: number | null;
  bidCount: number;
  minNextBidCents: number | null;
  athlete: PublicAuctionAthleteJson;
  race: PublicAuctionRaceJson;
};

export type PublicBidHistoryItemJson = {
  amountCents: number;
  placedAt: string;
  bidderLabel: string;
  leading: boolean;
};

export type PublicAuctionDetailJson = PublicAuctionSummaryJson & {
  bids: PublicBidHistoryItemJson[];
  bidsTruncated: boolean;
  serverNow: string;
};

export type PublicAuctionListJson = {
  items: PublicAuctionSummaryJson[];
  nextCursor: string | null;
  serverNow: string;
};
