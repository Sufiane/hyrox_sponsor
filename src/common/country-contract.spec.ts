import { COUNTRY_CODES } from '@hyrox-sponsor/shared/country';

describe('COUNTRY_CODES contract', () => {
  describe('when compared with the runtime region names', () => {
    it('resolves a name for every code', () => {
      const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });

      for (const code of COUNTRY_CODES) {
        expect(names.of(code), code).toBeDefined();
      }
    });
  });
});
