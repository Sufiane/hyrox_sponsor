import { createAthleteSearchApi } from './athlete-search-api.ts';
import type { AthleteSearchApi } from './athlete-search-api.ts';

export function publicAthleteSearchApi(fetchImpl: typeof fetch, clientIp: string | null): AthleteSearchApi {
  return createAthleteSearchApi({
    baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    fetchImpl,
    clientIp,
  });
}
