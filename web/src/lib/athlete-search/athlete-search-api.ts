import { ATHLETE_SEARCH_SORTS, ATHLETE_SEARCH_TRUST_BANDS, defaultDirFor } from '@hyrox-sponsor/shared/athlete-search';
import type { CountryCodeValue } from '@hyrox-sponsor/shared/country';
import type {
  AthleteSearchBand,
  AthleteSearchGender,
  AthleteSearchItem,
  AthleteSearchDir,
  AthleteSearchPage,
  AthleteSearchRaceWithinDays,
  AthleteSearchSort,
  RaceDivisionCode,
} from '@hyrox-sponsor/shared/athlete-search';
import { REQUEST_FAILED, sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export interface AthleteSearchParams {
  q: string;
  raceId: string | null;
  division: RaceDivisionCode | null;
  hasOpenAuctions: boolean;
  gender: AthleteSearchGender | null;
  raceWithinDays: AthleteSearchRaceWithinDays | null;
  trustBand: AthleteSearchBand | null;
  country: CountryCodeValue | null;
  sort: AthleteSearchSort;
  dir: AthleteSearchDir;
  cursor: string | null;
}

export interface AthleteSearchApi {
  search(params: AthleteSearchParams): Promise<ApiResult<AthleteSearchPage>>;
}

export interface AthleteSearchApiOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  clientIp?: string | null;
}

const BANDS: readonly string[] = ATHLETE_SEARCH_TRUST_BANDS;
const DEFAULT_SORT: AthleteSearchSort = ATHLETE_SEARCH_SORTS[0];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isTrust(value: unknown): value is AthleteSearchItem['trust'] {
  return (
    isRecord(value) && typeof value.score === 'number' && typeof value.band === 'string' && BANDS.includes(value.band)
  );
}

function isItem(value: unknown): value is AthleteSearchItem {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.displayName === 'string' &&
    (value.country === null || typeof value.country === 'string') &&
    isTrust(value.trust) &&
    typeof value.lifetimeSponsorshipCents === 'number' &&
    typeof value.upcomingRaceCount === 'number' &&
    typeof value.hasOpenAuctions === 'boolean'
  );
}

function isPage(value: unknown): value is AthleteSearchPage {
  return (
    isRecord(value) &&
    Array.isArray(value.items) &&
    value.items.every(isItem) &&
    (value.nextCursor === null || typeof value.nextCursor === 'string')
  );
}

function toQueryString(params: AthleteSearchParams): string {
  const query = new URLSearchParams();

  if (params.q !== '') {
    query.set('q', params.q);
  }

  if (params.raceId != null) {
    query.set('raceId', params.raceId);
  }

  if (params.division != null) {
    query.set('division', params.division);
  }

  if (params.hasOpenAuctions) {
    query.set('hasOpenAuctions', 'true');
  }

  if (params.gender != null) {
    query.set('gender', params.gender);
  }

  if (params.raceWithinDays != null) {
    query.set('raceWithinDays', String(params.raceWithinDays));
  }

  if (params.trustBand != null) {
    query.set('trustBand', params.trustBand);
  }

  if (params.country != null) {
    query.set('country', params.country);
  }

  if (params.sort !== DEFAULT_SORT) {
    query.set('sort', params.sort);
  }

  if (params.dir !== defaultDirFor(params.sort)) {
    query.set('dir', params.dir);
  }

  if (params.cursor != null) {
    query.set('cursor', params.cursor);
  }

  return query.toString();
}

export function createAthleteSearchApi(options: AthleteSearchApiOptions): AthleteSearchApi {
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = options.clientIp == null ? {} : { 'X-Forwarded-For': options.clientIp };

  return {
    async search(params: AthleteSearchParams): Promise<ApiResult<AthleteSearchPage>> {
      const queryString = toQueryString(params);
      const url = `${options.baseUrl}/public/athletes${queryString === '' ? '' : `?${queryString}`}`;
      const result = await sendJson<unknown>(fetchImpl, url, { method: 'GET', headers });

      if (!result.ok) {
        return result;
      }

      if (!isPage(result.value)) {
        return REQUEST_FAILED;
      }

      return { ok: true, value: result.value };
    },
  };
}
