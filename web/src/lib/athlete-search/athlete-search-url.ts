import {
  ATHLETE_SEARCH_GENDERS,
  ATHLETE_SEARCH_DIRS,
  ATHLETE_SEARCH_QUERY_MAX_LENGTH,
  ATHLETE_SEARCH_RACE_WITHIN_DAYS,
  ATHLETE_SEARCH_SORTS,
  ATHLETE_SEARCH_TRUST_BANDS,
  RACE_DIVISIONS,
  defaultDirFor,
} from '@hyrox-sponsor/shared/athlete-search';
import { isCountryCode } from '@hyrox-sponsor/shared/country';
import type { CountryCodeValue } from '@hyrox-sponsor/shared/country';
import type {
  AthleteSearchBand,
  AthleteSearchGender,
  AthleteSearchDir,
  AthleteSearchRaceWithinDays,
  AthleteSearchSort,
  RaceDivisionCode,
} from '@hyrox-sponsor/shared/athlete-search';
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

function asDir(value: string | null, sort: AthleteSearchSort): AthleteSearchDir {
  return ATHLETE_SEARCH_DIRS.find((dir) => dir === value) ?? defaultDirFor(sort);
}

function asGender(value: string | null): AthleteSearchGender | null {
  return ATHLETE_SEARCH_GENDERS.find((gender) => gender === value) ?? null;
}

function asTrustBand(value: string | null): AthleteSearchBand | null {
  return ATHLETE_SEARCH_TRUST_BANDS.find((band) => band === value) ?? null;
}

function asRaceWithinDays(value: string | null): AthleteSearchRaceWithinDays | null {
  return ATHLETE_SEARCH_RACE_WITHIN_DAYS.find((days) => String(days) === value) ?? null;
}

function asCountry(value: string | null): CountryCodeValue | null {
  const code = value?.toUpperCase() ?? '';

  return isCountryCode(code) ? code : null;
}

function boundedOrNull(value: string | null, maxLength: number): string | null {
  if (value == null || value === '' || value.length > maxLength) {
    return null;
  }

  return value;
}

function withRaceGuard(sort: AthleteSearchSort, raceId: string | null): AthleteSearchSort {
  return sort === 'finish' && raceId == null ? DEFAULT_SORT : sort;
}

export function parseSearchParams(search: URLSearchParams): AthleteSearchParams {
  const hasOpen = search.get('hasOpenAuctions');
  const raceId = boundedOrNull(search.get('raceId'), MAX_RACE_ID_LENGTH);
  const requestedSort = asSort(search.get('sort'));
  const sort = withRaceGuard(requestedSort, raceId);
  const dir = sort === requestedSort ? asDir(search.get('dir'), sort) : defaultDirFor(sort);

  return {
    q: (search.get('q') ?? '').trim().slice(0, ATHLETE_SEARCH_QUERY_MAX_LENGTH),
    raceId,
    division: asDivision(search.get('division')),
    hasOpenAuctions: hasOpen === '1' || hasOpen === 'true',
    gender: asGender(search.get('gender')),
    raceWithinDays: asRaceWithinDays(search.get('raceWithinDays')),
    trustBand: asTrustBand(search.get('trustBand')),
    country: asCountry(search.get('country')),
    sort,
    dir,
    cursor: boundedOrNull(search.get('cursor'), MAX_CURSOR_LENGTH),
  };
}

export function hasActiveFilters(params: AthleteSearchParams): boolean {
  return (
    params.raceId != null ||
    params.division != null ||
    params.gender != null ||
    params.raceWithinDays != null ||
    params.trustBand != null ||
    params.country != null ||
    params.hasOpenAuctions
  );
}

export function buildSearchHref(params: AthleteSearchParams, patch: Partial<AthleteSearchParams>): string {
  const next: AthleteSearchParams = { ...params, ...patch };

  if (!('cursor' in patch)) {
    next.cursor = null;
  }

  const sortBefore = next.sort;

  next.sort = withRaceGuard(next.sort, next.raceId);

  if (('sort' in patch || next.sort !== sortBefore) && !('dir' in patch)) {
    next.dir = defaultDirFor(next.sort);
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

  if (next.gender != null) {
    query.set('gender', next.gender);
  }

  if (next.raceWithinDays != null) {
    query.set('raceWithinDays', String(next.raceWithinDays));
  }

  if (next.trustBand != null) {
    query.set('trustBand', next.trustBand);
  }

  if (next.country != null) {
    query.set('country', next.country);
  }

  if (next.sort !== DEFAULT_SORT) {
    query.set('sort', next.sort);
  }

  if (next.dir !== defaultDirFor(next.sort)) {
    query.set('dir', next.dir);
  }

  if (next.cursor != null) {
    query.set('cursor', next.cursor);
  }

  const queryString = query.toString();

  return queryString === '' ? '/athletes' : `/athletes?${queryString}`;
}
