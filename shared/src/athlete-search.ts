export const ATHLETE_SEARCH_SORTS = ['name', 'sponsored', 'soonest', 'trust', 'finish'] as const;
export type AthleteSearchSort = (typeof ATHLETE_SEARCH_SORTS)[number];

export const ATHLETE_SEARCH_DIRS = ['asc', 'desc'] as const;
export type AthleteSearchDir = (typeof ATHLETE_SEARCH_DIRS)[number];

export const ATHLETE_SEARCH_GENDERS = ['men', 'women', 'mixed'] as const;
export type AthleteSearchGender = (typeof ATHLETE_SEARCH_GENDERS)[number];

export const ATHLETE_SEARCH_RACE_WITHIN_DAYS = [30, 90] as const;
export type AthleteSearchRaceWithinDays = (typeof ATHLETE_SEARCH_RACE_WITHIN_DAYS)[number];

export function defaultDirFor(sort: AthleteSearchSort): AthleteSearchDir {
  if (sort === 'sponsored' || sort === 'trust') {
    return 'desc';
  }

  return 'asc';
}

export const DEFAULT_ATHLETE_SEARCH_LIMIT = 20;
export const MAX_ATHLETE_SEARCH_LIMIT = 50;
export const ATHLETE_SEARCH_QUERY_MAX_LENGTH = 50;
export const ATHLETE_SEARCH_QUERY_PATTERN = /^[\p{L}\p{M} '.-]+$/u;

export const RACE_DIVISIONS = [
  'SINGLE_OPEN_MEN',
  'SINGLE_OPEN_WOMEN',
  'SINGLE_PRO_MEN',
  'SINGLE_PRO_WOMEN',
  'DOUBLES_OPEN_MEN',
  'DOUBLES_OPEN_WOMEN',
  'DOUBLES_OPEN_MIXED',
  'DOUBLES_PRO_MEN',
  'DOUBLES_PRO_WOMEN',
  'RELAY_MEN',
  'RELAY_WOMEN',
  'RELAY_MIXED',
] as const;
export type RaceDivisionCode = (typeof RACE_DIVISIONS)[number];

export const ATHLETE_SEARCH_TRUST_BANDS = ['low', 'building', 'good', 'excellent'] as const;
export type AthleteSearchBand = (typeof ATHLETE_SEARCH_TRUST_BANDS)[number];

export type AthleteSearchItem = {
  id: string;
  displayName: string;
  country: string | null;
  trust: { score: number; band: AthleteSearchBand };
  lifetimeSponsorshipCents: number;
  upcomingRaceCount: number;
  hasOpenAuctions: boolean;
};

export type AthleteSearchPage = {
  items: AthleteSearchItem[];
  nextCursor: string | null;
};
