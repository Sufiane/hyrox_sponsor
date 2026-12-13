import type { TrustBand } from './trust-api.ts';
import { bandLabel, factorLabel, signedPoints } from './trust-labels.ts';

describe('trust labels', () => {
  describe.each(['verified_entries', 'verified_results', 'completed_sponsorships', 'active_strikes'])(
    'factor %s',
    (code) => {
      it('has plain-language copy', () => {
        expect(factorLabel(code)).not.toBe(code);
        expect(factorLabel(code).length).toBeGreaterThan(0);
      });
    },
  );

  describe.each<TrustBand>(['low', 'building', 'good', 'excellent'])('band %s', (band) => {
    it('has plain-language copy', () => {
      expect(bandLabel(band).length).toBeGreaterThan(0);
    });
  });

  describe('when the factor code is unknown', () => {
    it('falls back to the raw code', () => {
      expect(factorLabel('mystery')).toBe('mystery');
    });
  });

  describe('signedPoints', () => {
    it.each([
      [5, '+5'],
      [-20, '-20'],
      [0, '0'],
    ])('formats %i as %s', (points, expected) => {
      expect(signedPoints(points)).toBe(expected);
    });
  });
});
