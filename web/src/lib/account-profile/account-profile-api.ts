import type { AthleteProfileSettings } from '@hyrox-sponsor/shared/athlete-profile';
import { REQUEST_FAILED, sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export interface AccountProfileApi {
  get(): Promise<ApiResult<AthleteProfileSettings>>;
  update(patch: Partial<AthleteProfileSettings>): Promise<ApiResult<AthleteProfileSettings>>;
}

function isSettings(value: unknown): value is AthleteProfileSettings {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const settings = value as Record<string, unknown>;

  return (
    (settings.country === null || typeof settings.country === 'string') && typeof settings.countryPublic === 'boolean'
  );
}

export function createAccountProfileApi(baseUrl: string, authedFetch: typeof fetch): AccountProfileApi {
  const url = `${baseUrl}/athletes/me/profile`;

  async function request(init: RequestInit): Promise<ApiResult<AthleteProfileSettings>> {
    const result = await sendJson<unknown>(authedFetch, url, init);

    if (!result.ok) {
      return result;
    }

    if (!isSettings(result.value)) {
      return REQUEST_FAILED;
    }

    return { ok: true, value: { country: result.value.country, countryPublic: result.value.countryPublic } };
  }

  return {
    get(): Promise<ApiResult<AthleteProfileSettings>> {
      return request({ method: 'GET' });
    },
    update(patch: Partial<AthleteProfileSettings>): Promise<ApiResult<AthleteProfileSettings>> {
      return request({
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
    },
  };
}
