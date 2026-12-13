import { createAthleteProfileApi } from './athlete-profile-api.ts';
import type { AthleteProfileApi } from './athlete-profile-api.ts';

export function publicAthleteProfileApi(fetchImpl: typeof fetch): AthleteProfileApi {
  return createAthleteProfileApi({
    baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    fetchImpl,
  });
}
