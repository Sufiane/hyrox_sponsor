import { COUNTRY_CODES } from '@hyrox-sponsor/shared/country';
import { countryName, countryOptions } from './country-options.ts';

describe('countryOptions', () => {
  it('has one entry per country code', () => {
    expect(countryOptions()).toHaveLength(COUNTRY_CODES.length);
  });

  it('maps ES to Spain', () => {
    expect(countryOptions()).toContainEqual({ code: 'ES', name: 'Spain' });
  });

  it('is sorted by name', () => {
    const names = countryOptions().map((option) => option.name);

    expect(names).toEqual([...names].sort((left, right) => left.localeCompare(right, 'en')));
  });
});

describe('countryName', () => {
  describe('when the code is known', () => {
    it('returns the English name', () => {
      expect(countryName('FR')).toBe('France');
    });
  });

  describe('when the code is unknown', () => {
    it('falls back to the code', () => {
      expect(countryName('ZZZ')).toBe('ZZZ');
    });
  });
});
