import { COUNTRY_CODES } from '@hyrox-sponsor/shared/country';
import type { CountryCodeValue } from '@hyrox-sponsor/shared/country';

export interface CountryOption {
  code: CountryCodeValue;
  name: string;
}

const NAMES = new Intl.DisplayNames(['en'], { type: 'region' });

export function countryName(code: string): string {
  try {
    return NAMES.of(code) ?? code;
  } catch {
    return code;
  }
}

export function countryOptions(): CountryOption[] {
  return COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((left, right) =>
    left.name.localeCompare(right.name, 'en'),
  );
}
