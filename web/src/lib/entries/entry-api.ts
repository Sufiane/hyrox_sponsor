import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { LoggedEntry, LogEntryInput } from './entry-types.ts';

export interface EntryApi {
  logRace(athleteId: string, input: LogEntryInput): Promise<ApiResult<LoggedEntry>>;
}

export function createEntryApi(baseUrl: string, authedFetch: typeof fetch): EntryApi {
  return {
    logRace(athleteId, input): Promise<ApiResult<LoggedEntry>> {
      return sendJson(authedFetch, `${baseUrl}/athletes/${encodeURIComponent(athleteId)}/race-entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
    },
  };
}
