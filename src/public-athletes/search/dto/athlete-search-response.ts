import type { CountryCode } from '../../../common/country-code';
import type { AthleteId } from '../../../common/ids';
import type { Cents } from '../../../common/money';
import type { PublicAthleteTrust } from '../../../trust/dto/public-athlete-trust-response';

export type AthleteSearchItemResponse = {
  id: AthleteId;
  displayName: string;
  country: CountryCode | null;
  trust: PublicAthleteTrust;
  lifetimeSponsorshipCents: Cents;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
};

export type AthleteSearchResponse = { items: AthleteSearchItemResponse[]; nextCursor: string | null };
