import { publicAthleteSearchApi } from '../../lib/athlete-search/athlete-search-api.server.ts';
import { loadAthleteSearch } from '../../lib/athlete-search/athlete-search-loader.ts';
import { publicResultsApi } from '../../lib/results/public-results-api.server.ts';
import { resolveClientIp } from '../../lib/server/client-ip.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ fetch, url, getClientAddress }) =>
  loadAthleteSearch(
    publicAthleteSearchApi(fetch, resolveClientIp(getClientAddress)),
    publicResultsApi(fetch),
    url.searchParams,
  );
