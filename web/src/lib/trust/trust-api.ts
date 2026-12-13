import { REQUEST_FAILED, sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export type TrustBand = 'low' | 'building' | 'good' | 'excellent';

export interface TrustFactor {
  code: string;
  count: number;
  points: number;
}

export interface TrustResponse {
  score: number;
  band: TrustBand;
  banned: boolean;
  baseScore: number;
  factors: TrustFactor[];
}

export interface TrustApi {
  fetchTrust(): Promise<ApiResult<TrustResponse>>;
}

const BANDS: readonly string[] = ['low', 'building', 'good', 'excellent'];

function isBand(value: unknown): value is TrustBand {
  return typeof value === 'string' && BANDS.includes(value);
}

function isFactor(value: unknown): value is TrustFactor {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const factor = value as Record<string, unknown>;

  return typeof factor.code === 'string' && typeof factor.count === 'number' && typeof factor.points === 'number';
}

export function createTrustApi(baseUrl: string, authedFetch: typeof fetch): TrustApi {
  return {
    async fetchTrust(): Promise<ApiResult<TrustResponse>> {
      const result = await sendJson<Partial<TrustResponse>>(authedFetch, `${baseUrl}/athletes/me/trust`, {
        method: 'GET',
      });

      if (!result.ok) {
        return result;
      }

      const { score, band, banned, baseScore, factors } = result.value;

      if (
        !isBand(band) ||
        typeof score !== 'number' ||
        typeof banned !== 'boolean' ||
        typeof baseScore !== 'number' ||
        !Array.isArray(factors) ||
        !factors.every(isFactor)
      ) {
        return REQUEST_FAILED;
      }

      return {
        ok: true,
        value: { score, band, banned, baseScore, factors },
      };
    },
  };
}
