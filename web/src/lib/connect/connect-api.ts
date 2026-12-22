import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export type ConnectStatus = 'NOT_STARTED' | 'INCOMPLETE' | 'RESTRICTED' | 'READY';

export interface ConnectStatusResponse {
  status: ConnectStatus;
  requirementsDue: string[] | null;
}

export interface OnboardingLink {
  url: string;
  expiresAt: string;
}

export type PayoutHoldKind = 'AWAITING_OPEN' | 'AWAITING_PAYOUT';

export interface PayoutHold {
  kind: PayoutHoldKind;
  raceEntryId: string;
  raceName: string;
  raceDate: string;
  auctionCount: number;
  since: string;
  deadlineAt: string | null;
}

export interface PayoutHoldsResponse {
  payoutStatus: ConnectStatus;
  holds: PayoutHold[];
}

export interface ConnectApi {
  fetchConnectStatus(): Promise<ApiResult<ConnectStatusResponse>>;
  fetchPayoutHolds(): Promise<ApiResult<PayoutHoldsResponse>>;
  requestOnboardingLink(): Promise<ApiResult<OnboardingLink>>;
}

function parseRequirementsDue(value: unknown): string[] | null {
  if (Array.isArray(value) && value.every((entry) => typeof entry === 'string')) {
    return value;
  }

  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseHold(value: unknown): PayoutHold | null {
  if (!isRecord(value)) {
    return null;
  }

  const { kind, raceEntryId, raceName, raceDate, auctionCount, since, deadlineAt } = value;

  if (
    (kind !== 'AWAITING_OPEN' && kind !== 'AWAITING_PAYOUT') ||
    typeof raceEntryId !== 'string' ||
    typeof raceName !== 'string' ||
    typeof raceDate !== 'string' ||
    typeof auctionCount !== 'number' ||
    typeof since !== 'string'
  ) {
    return null;
  }

  return {
    kind,
    raceEntryId,
    raceName,
    raceDate,
    auctionCount,
    since,
    deadlineAt: typeof deadlineAt === 'string' ? deadlineAt : null,
  };
}

function parseHolds(value: unknown): PayoutHold[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry) => parseHold(entry) ?? []);
}

export function createConnectApi(baseUrl: string, authedFetch: typeof fetch): ConnectApi {
  return {
    async fetchConnectStatus(): Promise<ApiResult<ConnectStatusResponse>> {
      const result = await sendJson<{ status: ConnectStatus; requirementsDue?: unknown }>(
        authedFetch,
        `${baseUrl}/athletes/me/connect/status`,
        { method: 'GET' },
      );

      if (!result.ok) {
        return result;
      }

      return {
        ok: true,
        value: { status: result.value.status, requirementsDue: parseRequirementsDue(result.value.requirementsDue) },
      };
    },

    async fetchPayoutHolds(): Promise<ApiResult<PayoutHoldsResponse>> {
      const result = await sendJson<{ payoutStatus: ConnectStatus; holds?: unknown }>(
        authedFetch,
        `${baseUrl}/athletes/me/connect/holds`,
        { method: 'GET' },
      );

      if (!result.ok) {
        return result;
      }

      return {
        ok: true,
        value: { payoutStatus: result.value.payoutStatus, holds: parseHolds(result.value.holds) },
      };
    },

    requestOnboardingLink(): Promise<ApiResult<OnboardingLink>> {
      return sendJson(authedFetch, `${baseUrl}/athletes/me/connect/onboarding-link`, {
        method: 'POST',
      });
    },
  };
}
