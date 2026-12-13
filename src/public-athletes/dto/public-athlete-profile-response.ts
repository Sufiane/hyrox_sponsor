import type { Cents } from '../../common/money';
import type { RaceId } from '../../common/ids';
import type { Seconds } from '../../common/seconds';
import type { RaceDivisionCode } from '../../races/race-division';
import type { PublicAthleteTrust } from '../../trust/dto/public-athlete-trust-response';

export type PublicProfileResult = { finishTimeSeconds: Seconds; verified: boolean };

export type PublicProfileEntry = {
  raceId: RaceId;
  raceName: string;
  location: string;
  date: Date;
  timezone: string;
  division: RaceDivisionCode;
  result: PublicProfileResult | null;
};

export type PublicAthleteProfile = {
  displayName: string;
  trust: PublicAthleteTrust;
  lifetimeSponsorshipCents: Cents;
  entriesTruncated: boolean;
  entries: PublicProfileEntry[];
};
