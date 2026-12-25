import {
  ATHLETE_SEARCH_QUERY_MAX_LENGTH,
  ATHLETE_SEARCH_SORTS,
  RACE_DIVISIONS,
} from '@hyrox-sponsor/shared/athlete-search';
import type { AthleteSearchSort, RaceDivisionCode } from '@hyrox-sponsor/shared/athlete-search';
import type { AthleteSearchParams } from './athlete-search-api.ts';

const MAX_CURSOR_LENGTH = 200;
const MAX_RACE_ID_LENGTH = 64;
const DEFAULT_SORT: AthleteSearchSort = ATHLETE_SEARCH_SORTS[0];

function asDivision(value: string | null): RaceDivisionCode | null {
  return RACE_DIVISIONS.find((division) => division === value) ?? null;
}

function asSort(value: string | null): AthleteSearchSort {
  return ATHLETE_SEARCH_SORTS.find((sort) => sort === value) ?? DEFAULT_SORT;
}

function boundedOrNull(value: string | null, maxLength: number): string | null {
  if (value == null || value === '' || value.length > maxLength) {
    return null;
  }

  return value;
}

export function parseSearchParams(search: URLSearchParams): AthleteSearchParams {
  const hasOpen = search.get('hasOpenAuctions');

  return {
    q: (search.get('q') ?? '').trim().slice(0, ATHLETE_SEARCH_QUERY_MAX_LENGTH),
    raceId: boundedOrNull(search.get('raceId'), MAX_RACE_ID_LENGTH),
    division: asDivision(search.get('division')),
    hasOpenAuctions: hasOpen === '1' || hasOpen === 'true',
    sort: asSort(search.get('sort')),
    cursor: boundedOrNull(search.get('cursor'), MAX_CURSOR_LENGTH),
  };
}

export function hasActiveFilters(params: AthleteSearchParams): boolean {
  return params.raceId != null || params.division != null || params.hasOpenAuctions;
}

export function buildSearchHref(params: AthleteSearchParams, patch: Partial<AthleteSearchParams>): string {
  const next: AthleteSearchParams = { ...params, ...patch };

  if (!('cursor' in patch)) {
    next.cursor = null;
  }

  const query = new URLSearchParams();

  if (next.q !== '') {
    query.set('q', next.q);
  }

  if (next.raceId != null) {
    query.set('raceId', next.raceId);
  }

  if (next.division != null) {
    query.set('division', next.division);
  }

  if (next.hasOpenAuctions) {
    query.set('hasOpenAuctions', '1');
  }

  if (next.sort !== DEFAULT_SORT) {
    query.set('sort', next.sort);
  }

  if (next.cursor != null) {
    query.set('cursor', next.cursor);
  }

  const queryString = query.toString();

  return queryString === '' ? '/athletes' : `/athletes?${queryString}`;
}
