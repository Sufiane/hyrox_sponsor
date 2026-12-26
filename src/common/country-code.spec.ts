import { countryCode, findCountryCode } from './country-code';
import { InvalidValueError } from './domain-error';

describe('countryCode', () => {
  describe('when the code is valid', () => {
    it('returns the code', () => {
      expect(countryCode('ES')).toBe('ES');
    });
  });

  describe('when the code is lowercase or padded', () => {
    it('returns the normalised code', () => {
      expect(countryCode(' es ')).toBe('ES');
    });
  });

  describe('when the code is not assigned', () => {
    it.each(['ZZ', 'UK', 'XK'])('rejects %s', (value) => {
      expect(() => countryCode(value)).toThrow(InvalidValueError);
      expect(() => countryCode(value)).toThrow('country_invalid');
    });
  });

  describe('when the value has the wrong shape', () => {
    it.each(['E', 'ESP', 'E1', ''])('rejects "%s"', (value) => {
      expect(() => countryCode(value)).toThrow('country_invalid');
    });
  });
});

describe('findCountryCode', () => {
  describe('when the value is null', () => {
    it('returns null', () => {
      expect(findCountryCode(null)).toBeNull();
    });
  });

  describe('when the value is invalid', () => {
    it('returns null', () => {
      expect(findCountryCode('ZZ')).toBeNull();
      expect(findCountryCode('')).toBeNull();
    });
  });

  describe('when the value is valid', () => {
    it('returns the normalised code', () => {
      expect(findCountryCode('fr')).toBe('FR');
    });
  });
});
