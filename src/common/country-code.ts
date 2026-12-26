import { isCountryCode } from '@hyrox-sponsor/shared/country';
import type { Brand } from './brand';
import { InvalidValueError } from './domain-error';

export type CountryCode = Brand<string, 'CountryCode'>;

export function findCountryCode(value: string | null): CountryCode | null {
  if (value == null) {
    return null;
  }

  const normalised = value.trim().toUpperCase();

  if (!isCountryCode(normalised)) {
    return null;
  }

  return normalised as CountryCode;
}

export function countryCode(value: string): CountryCode {
  const code = findCountryCode(value);

  if (code == null) {
    throw new InvalidValueError('country_invalid');
  }

  return code;
}
