import type { AthleteSearchPage } from '@hyrox-sponsor/shared/athlete-search';
import type { AthleteSearchApi, AthleteSearchParams } from './athlete-search-api.ts';
import { parseSearchParams } from './athlete-search-url.ts';

export type AthleteSearchStatus = 'ok' | 'rate_limited' | 'invalid' | 'unavailable';

export interface AthleteSearchData {
  params: AthleteSearchParams;
  status: AthleteSearchStatus;
  page: AthleteSearchPage | null;
}

function statusFor(httpStatus: number): AthleteSearchStatus {
  if (httpStatus === 429) {
    return 'rate_limited';
  }

  if (httpStatus === 400) {
    return 'invalid';
  }

  return 'unavailable';
}

export async function loadAthleteSearch(api: AthleteSearchApi, search: URLSearchParams): Promise<AthleteSearchData> {
  const params = parseSearchParams(search);
  const result = await api.search(params);

  if (result.ok) {
    return { params, status: 'ok', page: result.value };
  }

  return { params, status: statusFor(result.status), page: null };
}
