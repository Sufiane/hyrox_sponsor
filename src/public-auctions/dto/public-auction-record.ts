import type { CountryCode } from '../../common/country-code';
import type { AthleteId, AuctionId, BidderId, BidId, RaceId } from '../../common/ids';
import type { Cents } from '../../common/money';
import type { AuctionOutcomeValue, AuctionStatusValue } from '../../public-athletes/zone-state';
import type { RaceDivisionCode } from '../../races/race-division';
import type { BodyZoneValue } from '../../zones/zone-order';

export type StandingBid = { id: BidId; amountCents: Cents; status: 'LEADING' | 'WON' };

export type VisibleBid = { id: BidId; bidderId: BidderId; amountCents: Cents; placedAt: Date };

export type AuctionRecord = {
  id: AuctionId;
  zone: BodyZoneValue;
  status: AuctionStatusValue;
  outcome: AuctionOutcomeValue;
  openAt: Date;
  closeAt: Date;
  floorPriceCents: Cents;
  standingBids: StandingBid[];
  athlete: { id: AthleteId; name: string; country: CountryCode | null };
  race: { id: RaceId; name: string; location: string; date: Date; timezone: string; division: RaceDivisionCode };
};

export type AuctionDetailRecord = AuctionRecord & { bids: VisibleBid[] };
