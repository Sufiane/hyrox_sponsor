import { findCountryCode, type CountryCode } from '../common/country-code';

export function publicCountry(row: { country: string | null; countryPublic: boolean }): CountryCode | null {
  if (!row.countryPublic) {
    return null;
  }

  return findCountryCode(row.country);
}
