import {
  bandFor,
  computeTrustScore,
  MAX_SCORE,
  MIN_SCORE,
  TRUST_BAND_RANGES,
  type TrustBand,
  type TrustSignals,
} from './trust-score-policy';
import { trustScore } from '../common/trust-score';

const NO_SIGNALS: TrustSignals = {
  isBanned: false,
  verifiedEntries: 0,
  verifiedResults: 0,
  completedSponsorships: 0,
  activeStrikes: 0,
};

function signals(overrides: Partial<TrustSignals>): TrustSignals {
  return { ...NO_SIGNALS, ...overrides };
}

describe('computeTrustScore', () => {
  describe('when there are no signals', () => {
    it('scores the base 50 with zero factor points', () => {
      const breakdown = computeTrustScore(NO_SIGNALS);

      expect(breakdown.score).toBe(50);
      expect(breakdown.baseScore).toBe(50);
      expect(breakdown.factors).toEqual([
        { code: 'verified_entries', count: 0, points: 0 },
        { code: 'verified_results', count: 0, points: 0 },
        { code: 'completed_sponsorships', count: 0, points: 0 },
        { code: 'active_strikes', count: 0, points: 0 },
      ]);
    });
  });

  describe('when verified entries reach the cap', () => {
    it.each([3, 4])('caps at +15 with %i entries', (verifiedEntries) => {
      expect(computeTrustScore(signals({ verifiedEntries })).score).toBe(65);
    });
  });

  describe('when verified results reach the cap', () => {
    it.each([2, 3])('caps at +10 with %i results', (verifiedResults) => {
      expect(computeTrustScore(signals({ verifiedResults })).score).toBe(60);
    });
  });

  describe('when completed sponsorships reach the cap', () => {
    it.each([5, 6])('caps at +25 with %i sponsorships', (completedSponsorships) => {
      expect(computeTrustScore(signals({ completedSponsorships })).score).toBe(75);
    });
  });

  describe('when every positive cap is reached', () => {
    it('scores exactly 100', () => {
      const breakdown = computeTrustScore(
        signals({ verifiedEntries: 3, verifiedResults: 2, completedSponsorships: 5 }),
      );

      expect(breakdown.score).toBe(100);
    });
  });

  describe('when the athlete has one strike', () => {
    it('scores 30', () => {
      expect(computeTrustScore(signals({ activeStrikes: 1 })).score).toBe(30);
    });
  });

  describe('when strikes push the total below zero', () => {
    it('clamps to 0', () => {
      expect(computeTrustScore(signals({ activeStrikes: 3 })).score).toBe(0);
    });
  });

  describe('when strikes accompany every positive signal', () => {
    it('scores 60', () => {
      const breakdown = computeTrustScore(
        signals({ verifiedEntries: 3, verifiedResults: 2, completedSponsorships: 5, activeStrikes: 2 }),
      );

      expect(breakdown.score).toBe(60);
    });
  });

  describe('when the athlete is banned', () => {
    it('forces 0 whatever the other signals', () => {
      const breakdown = computeTrustScore(
        signals({ isBanned: true, verifiedEntries: 3, verifiedResults: 2, completedSponsorships: 5 }),
      );

      expect(breakdown.score).toBe(0);
    });
  });

  describe('when no clamp or ban applies', () => {
    it('has factor points plus base equal to the score', () => {
      const breakdown = computeTrustScore(
        signals({ verifiedEntries: 2, verifiedResults: 1, completedSponsorships: 3, activeStrikes: 1 }),
      );
      const total = breakdown.factors.reduce((sum, factor) => sum + factor.points, breakdown.baseScore);

      expect(total).toBe(breakdown.score);
      expect(breakdown.score).toBe(60);
    });
  });
});

describe('bandFor', () => {
  it.each([
    [0, 'low'],
    [24, 'low'],
    [25, 'building'],
    [59, 'building'],
    [60, 'good'],
    [84, 'good'],
    [85, 'excellent'],
    [100, 'excellent'],
  ])('maps %i to %s', (value, band) => {
    expect(bandFor(trustScore(value))).toBe(band);
  });
});

describe('TRUST_BAND_RANGES', () => {
  describe('when every score from 0 to 100 is checked', () => {
    it('places it inside the range of its band', () => {
      for (let i = MIN_SCORE; i <= MAX_SCORE; i += 1) {
        const range = TRUST_BAND_RANGES[bandFor(trustScore(i))];

        expect(i).toBeGreaterThanOrEqual(range.min);
        expect(i).toBeLessThanOrEqual(range.max);
      }
    });
  });

  describe('when the ranges are sorted by min', () => {
    it('tiles 0 to 100 without gap or overlap', () => {
      const ranges = Object.values(TRUST_BAND_RANGES).sort((first, second) => first.min - second.min);

      expect(ranges[0].min).toBe(MIN_SCORE);
      expect(ranges[ranges.length - 1].max).toBe(MAX_SCORE);

      for (let i = 1; i < ranges.length; i += 1) {
        expect(ranges[i].min).toBe(ranges[i - 1].max + 1);
      }
    });
  });

  it('matches the documented band edges', () => {
    const expected: Record<TrustBand, { min: number; max: number }> = {
      low: { min: 0, max: 24 },
      building: { min: 25, max: 59 },
      good: { min: 60, max: 84 },
      excellent: { min: 85, max: 100 },
    };

    expect(TRUST_BAND_RANGES).toEqual(expected);
  });
});
