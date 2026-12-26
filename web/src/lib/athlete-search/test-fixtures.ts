import type { AthleteSearchItem, AthleteSearchPage } from '@hyrox-sponsor/shared/athlete-search';
import type { PublicRaceListItem } from '../results/results-types.ts';
import type { AthleteSearchParams } from './athlete-search-api.ts';

export const DEFAULT_PARAMS: AthleteSearchParams = {
  q: '',
  raceId: null,
  division: null,
  hasOpenAuctions: false,
  gender: null,
  raceWithinDays: null,
  trustBand: null,
  country: null,
  sort: 'name',
  dir: 'asc',
  cursor: null,
};

export function athleteItem(overrides: Partial<AthleteSearchItem> = {}): AthleteSearchItem {
  return {
    id: 'ath_1',
    displayName: 'Sam K.',
    country: null,
    trust: { score: 65, band: 'good' },
    lifetimeSponsorshipCents: 1_250_000,
    upcomingRaceCount: 2,
    hasOpenAuctions: true,
    ...overrides,
  };
}

export function athletePage(overrides: Partial<AthleteSearchPage> = {}): AthleteSearchPage {
  return { items: [athleteItem()], nextCursor: null, ...overrides };
}

export function raceItem(overrides: Partial<PublicRaceListItem> = {}): PublicRaceListItem {
  return {
    id: 'r1',
    name: 'Hyrox Berlin',
    location: 'Berlin',
    date: '2026-05-10T00:00:00.000Z',
    timezone: 'Europe/Berlin',
    resultCount: 10,
    verifiedCount: 5,
    ...overrides,
  };
}
