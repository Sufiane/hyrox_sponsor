import { errorCode } from '../auth/error-code.ts';
import type { SessionStaff } from '../staff/staff-auth-types.ts';

export interface BackendStaffTokenPayload {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface BackendStaffAuthPayload extends BackendStaffTokenPayload {
  staff: SessionStaff;
}

export type BackendStaffAuthResult<T> = { ok: true; value: T } | { ok: false; status: number; code: string };

export interface BackendStaffAuth {
  login(
    email: string,
    password: string,
    clientIp: string | null,
  ): Promise<BackendStaffAuthResult<BackendStaffAuthPayload>>;
  refresh(refreshToken: string, clientIp: string | null): Promise<BackendStaffAuthResult<BackendStaffTokenPayload>>;
  logout(refreshToken: string, clientIp: string | null): Promise<void>;
}

export interface BackendStaffAuthDeps {
  baseUrl: string;
  fetchImpl: typeof fetch;
}

async function post<T>(
  deps: BackendStaffAuthDeps,
  path: string,
  body: unknown,
  okStatus: number,
  clientIp: string | null,
): Promise<BackendStaffAuthResult<T>> {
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

export function createBackendStaffAuth(deps: BackendStaffAuthDeps): BackendStaffAuth {
  return {
    login: (email, password, clientIp) => post(deps, '/staff/auth/login', { email, password }, 200, clientIp),
    refresh: (refreshToken, clientIp) => post(deps, '/staff/auth/refresh', { refreshToken }, 200, clientIp),
    async logout(refreshToken: string, clientIp: string | null): Promise<void> {
      await post(deps, '/staff/auth/logout', { refreshToken }, 204, clientIp);
    },
  };
}
