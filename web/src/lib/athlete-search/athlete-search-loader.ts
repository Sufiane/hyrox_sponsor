import type { AthleteSearchPage } from '@hyrox-sponsor/shared/athlete-search';
import type { ResultsApi } from '../results/results-api.ts';
import type { PublicRaceListItem } from '../results/results-types.ts';
import type { AthleteSearchApi, AthleteSearchParams } from './athlete-search-api.ts';
import { parseSearchParams } from './athlete-search-url.ts';

export type AthleteSearchStatus = 'ok' | 'rate_limited' | 'invalid' | 'unavailable';

export interface AthleteSearchData {
  params: AthleteSearchParams;
  status: AthleteSearchStatus;
  page: AthleteSearchPage | null;
  races: PublicRaceListItem[];
}

export type RaceListApi = Pick<ResultsApi, 'listRaces'>;

const MAX_RACE_PAGES = 5;

function statusFor(httpStatus: number): AthleteSearchStatus {
  if (httpStatus === 429) {
    return 'rate_limited';
  }

  if (httpStatus === 400) {
    return 'invalid';
  }

  return 'unavailable';
}

async function loadRaces(api: RaceListApi): Promise<PublicRaceListItem[]> {
  const races: PublicRaceListItem[] = [];
  let cursor: string | undefined;

  try {
    for (let i = 0; i < MAX_RACE_PAGES; i++) {
      const result = await api.listRaces(cursor);

      if (!result.ok) {
        return races;
      }

      races.push(...result.value.items);

      if (result.value.nextCursor == null) {
        return races;
      }

      cursor = result.value.nextCursor;
    }
  } catch {
    return races;
  }

  return races;
}

export async function loadAthleteSearch(
  api: AthleteSearchApi,
  racesApi: RaceListApi,
  search: URLSearchParams,
): Promise<AthleteSearchData> {
  const params = parseSearchParams(search);
  const [result, races] = await Promise.all([api.search(params), loadRaces(racesApi)]);

  if (result.ok) {
    return { params, status: 'ok', page: result.value, races };
  }

  return { params, status: statusFor(result.status), page: null, races };
}
