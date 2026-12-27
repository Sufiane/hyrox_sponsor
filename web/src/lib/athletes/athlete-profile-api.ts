import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
import { REQUEST_FAILED, sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { TrustBand } from '../trust/trust-api.ts';

export interface ProfileResult {
  finishTimeSeconds: number;
  verified: boolean;
}

export const ZONE_STATES = ['available', 'held', 'sponsored'] as const;

export type ZoneState = (typeof ZONE_STATES)[number];

export interface ProfileZone {
  zone: BodyZone;
  state: ZoneState;
  auctionId: string | null;
}

export interface ProfileEntry {
  raceId: string;
  raceName: string;
  location: string;
  date: string;
  timezone: string;
  division: string;
  result: ProfileResult | null;
  zones: ProfileZone[] | null;
}

export interface AthleteProfile {
  displayName: string;
  country: string | null;
  trust: { score: number; band: TrustBand };
  lifetimeSponsorshipCents: number;
  entriesTruncated: boolean;
  entries: ProfileEntry[];
}

export interface AthleteProfileApiOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

export interface AthleteProfileApi {
  getProfile(athleteId: string): Promise<ApiResult<AthleteProfile>>;
}

const BANDS: readonly string[] = ['low', 'building', 'good', 'excellent'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isResult(value: unknown): value is ProfileResult {
  return isRecord(value) && typeof value.finishTimeSeconds === 'number' && typeof value.verified === 'boolean';
}

function isZone(value: unknown): value is ProfileZone {
  return (
    isRecord(value) &&
    typeof value.zone === 'string' &&
    (BODY_ZONES as readonly string[]).includes(value.zone) &&
    typeof value.state === 'string' &&
    (ZONE_STATES as readonly string[]).includes(value.state) &&
    (value.auctionId === null || typeof value.auctionId === 'string')
  );
}

function isZoneList(value: unknown): value is ProfileZone[] {
  return (
    Array.isArray(value) &&
    value.length === BODY_ZONES.length &&
    value.every(isZone) &&
    new Set(value.map((entry) => entry.zone)).size === BODY_ZONES.length
  );
}

function isEntry(value: unknown): value is ProfileEntry {
  return (
    isRecord(value) &&
    typeof value.raceId === 'string' &&
    typeof value.raceName === 'string' &&
    typeof value.location === 'string' &&
    typeof value.date === 'string' &&
    typeof value.timezone === 'string' &&
    typeof value.division === 'string' &&
    (value.result === null || isResult(value.result)) &&
    (value.zones === null || isZoneList(value.zones))
  );
}

function isTrust(value: unknown): value is AthleteProfile['trust'] {
  return (
    isRecord(value) && typeof value.score === 'number' && typeof value.band === 'string' && BANDS.includes(value.band)
  );
}

function isProfile(value: unknown): value is AthleteProfile {
  return (
    isRecord(value) &&
    typeof value.displayName === 'string' &&
    (value.country === null || typeof value.country === 'string') &&
    isTrust(value.trust) &&
    typeof value.lifetimeSponsorshipCents === 'number' &&
    typeof value.entriesTruncated === 'boolean' &&
    Array.isArray(value.entries) &&
    value.entries.every(isEntry)
  );
}

export function createAthleteProfileApi(options: AthleteProfileApiOptions): AthleteProfileApi {
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    async getProfile(athleteId: string): Promise<ApiResult<AthleteProfile>> {
      const result = await sendJson<unknown>(
        fetchImpl,
        `${options.baseUrl}/public/athletes/${encodeURIComponent(athleteId)}`,
        {
          method: 'GET',
        },
      );

      if (!result.ok) {
        return result;
      }

      if (!isProfile(result.value)) {
        return REQUEST_FAILED;
      }

      return { ok: true, value: result.value };
    },
  };
}
