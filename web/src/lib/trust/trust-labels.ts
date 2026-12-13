import type { TrustBand } from './trust-api.ts';

const FACTOR_LABELS: Record<string, string> = {
  verified_entries: 'Verified race entries',
  verified_results: 'Verified race results',
  completed_sponsorships: 'Completed sponsorships',
  active_strikes: 'Active strikes',
};

const BAND_LABELS: Record<TrustBand, string> = {
  low: 'Low trust',
  building: 'Building trust',
  good: 'Good standing',
  excellent: 'Excellent standing',
};

export function factorLabel(code: string): string {
  return FACTOR_LABELS[code] ?? code;
}

export function bandLabel(band: TrustBand): string {
  return BAND_LABELS[band];
}

export function signedPoints(points: number): string {
  if (points > 0) {
    return `+${points}`;
  }

  return String(points);
}
