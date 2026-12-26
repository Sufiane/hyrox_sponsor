import { trustScore, type TrustScore } from '../common/trust-score';

export const TRUST_BASE_SCORE = 50;
export const ENTRY_POINTS = 5;
export const ENTRY_CAP = 3;
export const RESULT_POINTS = 5;
export const RESULT_CAP = 2;
export const SPONSORSHIP_POINTS = 5;
export const SPONSORSHIP_CAP = 5;
export const STRIKE_PENALTY = 20;

export const MIN_SCORE = 0;
export const MAX_SCORE = 100;
const BUILDING_FROM = 25;
const GOOD_FROM = 60;
const EXCELLENT_FROM = 85;

export type TrustBand = 'low' | 'building' | 'good' | 'excellent';

export type TrustFactorCode = 'verified_entries' | 'verified_results' | 'completed_sponsorships' | 'active_strikes';

export type TrustSignals = {
  isBanned: boolean;
  verifiedEntries: number;
  verifiedResults: number;
  completedSponsorships: number;
  activeStrikes: number;
};

export type TrustFactor = {
  code: TrustFactorCode;
  count: number;
  points: number;
};

export type TrustScoreBreakdown = {
  score: TrustScore;
  baseScore: number;
  factors: TrustFactor[];
};

export function computeTrustScore(signals: TrustSignals): TrustScoreBreakdown {
  const factors: TrustFactor[] = [
    {
      code: 'verified_entries',
      count: signals.verifiedEntries,
      points: ENTRY_POINTS * Math.min(signals.verifiedEntries, ENTRY_CAP),
    },
    {
      code: 'verified_results',
      count: signals.verifiedResults,
      points: RESULT_POINTS * Math.min(signals.verifiedResults, RESULT_CAP),
    },
    {
      code: 'completed_sponsorships',
      count: signals.completedSponsorships,
      points: SPONSORSHIP_POINTS * Math.min(signals.completedSponsorships, SPONSORSHIP_CAP),
    },
    { code: 'active_strikes', count: signals.activeStrikes, points: 0 - STRIKE_PENALTY * signals.activeStrikes },
  ];
  const raw = factors.reduce((sum, factor) => sum + factor.points, TRUST_BASE_SCORE);
  const clamped = Math.min(MAX_SCORE, Math.max(MIN_SCORE, raw));

  return { score: trustScore(signals.isBanned ? MIN_SCORE : clamped), baseScore: TRUST_BASE_SCORE, factors };
}

export function bandFor(score: TrustScore): TrustBand {
  if (score >= EXCELLENT_FROM) {
    return 'excellent';
  }

  if (score >= GOOD_FROM) {
    return 'good';
  }

  if (score >= BUILDING_FROM) {
    return 'building';
  }

  return 'low';
}

export const TRUST_BAND_RANGES: Record<TrustBand, { min: number; max: number }> = {
  low: { min: MIN_SCORE, max: BUILDING_FROM - 1 },
  building: { min: BUILDING_FROM, max: GOOD_FROM - 1 },
  good: { min: GOOD_FROM, max: EXCELLENT_FROM - 1 },
  excellent: { min: EXCELLENT_FROM, max: MAX_SCORE },
};
