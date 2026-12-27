import type { CountryCode } from '../../common/country-code';
import type { Cents } from '../../common/money';
import type { AuctionId, RaceId } from '../../common/ids';
import type { Seconds } from '../../common/seconds';
import type { RaceDivisionCode } from '../../races/race-division';
import type { BodyZoneValue } from '../../zones/zone-order';
import type { PublicAthleteTrust } from '../../trust/dto/public-athlete-trust-response';

export type PublicProfileResult = { finishTimeSeconds: Seconds; verified: boolean };

export type PublicZoneState = 'available' | 'held' | 'sponsored';

export type PublicProfileZone = { zone: BodyZoneValue; state: PublicZoneState; auctionId: AuctionId | null };

export type PublicProfileEntry = {
  raceId: RaceId;
  raceName: string;
  location: string;
  date: Date;
  timezone: string;
  division: RaceDivisionCode;
  result: PublicProfileResult | null;
  zones: PublicProfileZone[] | null;
};

export type PublicAthleteProfile = {
  displayName: string;
  country: CountryCode | null;
  trust: PublicAthleteTrust;
  lifetimeSponsorshipCents: Cents;
  entriesTruncated: boolean;
  entries: PublicProfileEntry[];
};
