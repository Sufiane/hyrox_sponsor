import { COUNTRY_CODES, countryFlag, isCountryCode } from './country';

describe('COUNTRY_CODES', () => {
  it('has the 249 assigned alpha-2 codes', () => {
    expect(COUNTRY_CODES).toHaveLength(249);
  });

  it('is unique', () => {
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
  });

  it('is sorted', () => {
    expect([...COUNTRY_CODES]).toEqual([...COUNTRY_CODES].sort());
  });

  it('only holds uppercase two-letter codes', () => {
    for (const code of COUNTRY_CODES) {
      expect(code).toMatch(/^[A-Z]{2}$/);
    }
  });

  it('excludes reserved and user-assigned codes', () => {
    for (const code of ['EU', 'UK', 'UN', 'XK', 'XX']) {
      expect(COUNTRY_CODES).not.toContain(code);
    }
  });
});

describe('isCountryCode', () => {
  describe('when the code is assigned and uppercase', () => {
    it('returns true', () => {
      expect(isCountryCode('ES')).toBe(true);
    });
  });

  describe('when the code is lowercase', () => {
    it('returns false', () => {
      expect(isCountryCode('es')).toBe(false);
    });
  });

  describe('when the code is not assigned', () => {
    it('returns false', () => {
      expect(isCountryCode('UK')).toBe(false);
      expect(isCountryCode('XK')).toBe(false);
    });
  });
});

describe('countryFlag', () => {
  describe('when the code is valid', () => {
    it('returns the regional indicator pair', () => {
      expect(countryFlag('ES')).toBe(String.fromCodePoint(0x1f1ea, 0x1f1f8));
    });
  });

  describe('when the code is invalid', () => {
    it('returns an empty string', () => {
      expect(countryFlag('zz9')).toBe('');
      expect(countryFlag('')).toBe('');
    });
  });
});
