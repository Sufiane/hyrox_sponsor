import { publicCountry } from './public-country';

describe('publicCountry', () => {
  describe('when the athlete opted in with a valid code', () => {
    it('returns the code', () => {
      expect(publicCountry({ country: 'ES', countryPublic: true })).toBe('ES');
    });
  });

  describe('when the athlete opted in with an unknown code', () => {
    it('returns null', () => {
      expect(publicCountry({ country: 'ZZ', countryPublic: true })).toBeNull();
    });
  });

  describe('when the athlete did not opt in', () => {
    it('returns null even if a country is stored', () => {
      expect(publicCountry({ country: 'ES', countryPublic: false })).toBeNull();
    });
  });

  describe('when there is no country', () => {
    it('returns null', () => {
      expect(publicCountry({ country: null, countryPublic: true })).toBeNull();
      expect(publicCountry({ country: null, countryPublic: false })).toBeNull();
    });
  });
});
