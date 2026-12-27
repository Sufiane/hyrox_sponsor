import type { CountryCode } from '../../common/country-code';
import type { AuctionId, AthleteId, RaceId } from '../../common/ids';
import type { Cents } from '../../common/money';
import type { PublicZoneState } from '../../public-athletes/dto/public-athlete-profile-response';
import type { RaceDivisionCode } from '../../races/race-division';
import type { BodyZoneValue } from '../../zones/zone-order';

export type PublicAuctionStatus = 'SCHEDULED' | 'OPEN' | 'CLOSED';

export type PublicAuctionAthlete = { id: AthleteId; displayName: string; country: CountryCode | null };

export type PublicAuctionRace = {
  id: RaceId;
  name: string;
  location: string;
  date: Date;
  timezone: string;
  division: RaceDivisionCode;
};

export type PublicAuctionSummary = {
  id: AuctionId;
  zone: BodyZoneValue;
  state: PublicZoneState;
  status: PublicAuctionStatus;
  openAt: Date;
  closeAt: Date;
  floorPriceCents: Cents;
  currentBidCents: Cents | null;
  bidCount: number;
  minNextBidCents: Cents | null;
  athlete: PublicAuctionAthlete;
  race: PublicAuctionRace;
};

export type PublicBidHistoryItem = {
  amountCents: Cents;
  placedAt: Date;
  bidderLabel: string;
  leading: boolean;
};

export type PublicAuctionDetail = PublicAuctionSummary & {
  bids: PublicBidHistoryItem[];
  bidsTruncated: boolean;
  serverNow: Date;
};

export type PublicAuctionList = {
  items: PublicAuctionSummary[];
  nextCursor: string | null;
  serverNow: Date;
};
