import type { PasswordResetRequestedResult } from '@hyrox-sponsor/shared/password-reset';
import { errorCode } from '../auth/error-code.ts';
import type { SessionAthlete, SignupInput, VerificationPendingResult } from '../auth/auth-types.ts';

export interface BackendTokenPayload {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface BackendAuthPayload extends BackendTokenPayload {
  athlete: SessionAthlete;
}

export type BackendAuthResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string };

export interface BackendAuth {
  login(email: string, password: string, clientIp: string | null): Promise<BackendAuthResult<BackendAuthPayload>>;
  signup(input: SignupInput, clientIp: string | null): Promise<BackendAuthResult<VerificationPendingResult>>;
  verifyEmail(token: string, clientIp: string | null): Promise<BackendAuthResult<void>>;
  resendVerification(email: string, clientIp: string | null): Promise<BackendAuthResult<VerificationPendingResult>>;
  requestPasswordReset(
    email: string,
    clientIp: string | null,
  ): Promise<BackendAuthResult<PasswordResetRequestedResult>>;
  confirmPasswordReset(token: string, newPassword: string, clientIp: string | null): Promise<BackendAuthResult<void>>;
  refresh(refreshToken: string, clientIp: string | null): Promise<BackendAuthResult<BackendTokenPayload>>;
  logout(refreshToken: string, clientIp: string | null): Promise<void>;
}

export interface BackendAuthDeps {
  baseUrl: string;
  fetchImpl: typeof fetch;
}

async function post<T>(
  deps: BackendAuthDeps,
  path: string,
  body: unknown,
  okStatus: number,
  clientIp: string | null,
): Promise<BackendAuthResult<T>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };

  if (clientIp != null) {
    headers['X-Forwarded-For'] = clientIp;
  }

  try {
    const response = await deps.fetchImpl(`${deps.baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (response.status !== okStatus) {
      return { ok: false, status: response.status, code: await errorCode(response) };
    }

    if (okStatus === 204) {
      return { ok: true, value: undefined as T };
    }

    return { ok: true, value: (await response.json()) as T };
  } catch {
    return { ok: false, status: 502, code: 'request_failed' };
  }
}

export function createBackendAuth(deps: BackendAuthDeps): BackendAuth {
  return {
    login: (email, password, clientIp) => post(deps, '/auth/login', { email, password }, 200, clientIp),
    signup: (input, clientIp) => post(deps, '/auth/signup', input, 202, clientIp),
    verifyEmail: (token, clientIp) => post(deps, '/auth/verify-email', { token }, 204, clientIp),
    resendVerification: (email, clientIp) => post(deps, '/auth/verification-email/resend', { email }, 202, clientIp),
    requestPasswordReset: (email, clientIp) => post(deps, '/auth/password-reset/request', { email }, 202, clientIp),
    confirmPasswordReset: (token, newPassword, clientIp) =>
      post(deps, '/auth/password-reset/confirm', { token, newPassword }, 204, clientIp),
    refresh: (refreshToken, clientIp) => post(deps, '/auth/refresh', { refreshToken }, 200, clientIp),

    async logout(refreshToken: string, clientIp: string | null): Promise<void> {
      await post(deps, '/auth/logout', { refreshToken }, 204, clientIp);
    },
  };
}
