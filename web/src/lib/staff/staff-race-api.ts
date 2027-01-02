import { sendJson, sendNoContent } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { StaffRace, StaffRaceInput } from './staff-race-types.ts';

export interface StaffRaceApi {
  list(includeArchived: boolean): Promise<ApiResult<StaffRace[]>>;
  create(input: StaffRaceInput): Promise<ApiResult<StaffRace>>;
  update(raceId: string, patch: Partial<StaffRaceInput>): Promise<ApiResult<StaffRace>>;
  archive(raceId: string): Promise<ApiResult<undefined>>;
  unarchive(raceId: string): Promise<ApiResult<undefined>>;
}

function jsonRequest(method: 'POST' | 'PATCH', body: unknown): RequestInit {
  return {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  };
}

export function createStaffRaceApi(baseUrl: string, authedFetch: typeof fetch): StaffRaceApi {
  const racePath = (raceId: string): string => `${baseUrl}/staff/races/${encodeURIComponent(raceId)}`;

  return {
    list(includeArchived: boolean): Promise<ApiResult<StaffRace[]>> {
      return sendJson(authedFetch, `${baseUrl}/staff/races?includeArchived=${includeArchived}`, { method: 'GET' });
    },

    create(input: StaffRaceInput): Promise<ApiResult<StaffRace>> {
      return sendJson(authedFetch, `${baseUrl}/staff/races`, jsonRequest('POST', input));
    },

    update(raceId: string, patch: Partial<StaffRaceInput>): Promise<ApiResult<StaffRace>> {
      return sendJson(authedFetch, racePath(raceId), jsonRequest('PATCH', patch));
    },

    archive(raceId: string): Promise<ApiResult<undefined>> {
      return sendNoContent(authedFetch, `${racePath(raceId)}/archive`, { method: 'POST' });
    },

    unarchive(raceId: string): Promise<ApiResult<undefined>> {
      return sendNoContent(authedFetch, `${racePath(raceId)}/unarchive`, { method: 'POST' });
    },
  };
}
