import { sendJson } from '../results/api-result.ts';
import type { ApiResult } from '../results/api-result.ts';

export interface RecoverySession {
  amountCents: number;
  zone: string;
  raceName: string;
  deadlineAt: string;
  clientSecret: string;
  paymentMethodId: string;
}

export interface PaymentRecoveryApi {
  openSession(token: string): Promise<ApiResult<RecoverySession>>;
}

function isRecoverySession(value: unknown): value is RecoverySession {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;

  return (
    typeof record.amountCents === 'number' &&
    typeof record.zone === 'string' &&
    typeof record.raceName === 'string' &&
    typeof record.deadlineAt === 'string' &&
    typeof record.clientSecret === 'string' &&
    typeof record.paymentMethodId === 'string'
  );
}

export function createPaymentRecoveryApi(baseUrl: string, fetchImpl: typeof fetch): PaymentRecoveryApi {
  return {
    async openSession(token: string): Promise<ApiResult<RecoverySession>> {
      const result = await sendJson<unknown>(fetchImpl, `${baseUrl}/payment-recoveries/session`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token }),
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        cache: 'no-store',
      });

      if (!result.ok) {
        return result;
      }

      return isRecoverySession(result.value)
        ? { ok: true, value: result.value }
        : { ok: false, status: 502, code: 'request_failed' };
    },
  };
}
