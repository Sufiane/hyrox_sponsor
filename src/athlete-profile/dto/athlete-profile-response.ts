import type { CountryCode } from '../../common/country-code';

export type AthleteProfileResponse = {
  country: CountryCode | null;
  countryPublic: boolean;
};
