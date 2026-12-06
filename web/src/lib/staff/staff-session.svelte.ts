import { createStaffAuthApi } from './staff-auth-api.ts';
import type { StaffAuthApi } from './staff-auth-api.ts';
import { StaffApiError } from './staff-auth-types.ts';
import type { SessionStaff, StaffAccessGrant } from './staff-auth-types.ts';

export type StaffSessionStatus = 'loading' | 'authenticated' | 'anonymous';

export interface LockManagerLike {
  request<T>(name: string, callback: () => Promise<T>): Promise<T>;
}

export interface StaffSessionDeps {
  authApi: StaffAuthApi;
  now?: () => number;
  locks?: LockManagerLike | null;
  fetchMe?: (token: string) => Promise<SessionStaff | null>;
}

export interface StaffSession {
  readonly status: StaffSessionStatus;
  readonly staff: SessionStaff | null;
  bootstrap(): Promise<void>;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<boolean>;
  getAccessToken(): string | null;
  isExpiringSoon(): boolean;
}

const LOCK_NAME = 'hyrox-staff-session-refresh';
const EXPIRY_MARGIN_MS = 30_000;

async function fetchStaff(token: string): Promise<SessionStaff | null> {
  const baseUrl = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000';
  const response = await fetch(`${baseUrl}/staff/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!response.ok) {
    return null;
  }

  const body = (await response.json()) as SessionStaff;

  return {
    id: body.id,
    name: body.name,
    email: body.email,
  };
}

export function createStaffSession(deps: StaffSessionDeps): StaffSession {
  const now = deps.now ?? Date.now;
  const locks = deps.locks ?? null;
  const fetchMe = deps.fetchMe ?? fetchStaff;

  let status = $state<StaffSessionStatus>('loading');
  let staff = $state<SessionStaff | null>(null);
  let accessToken: string | null = null;
  let expiresAt = 0;
  let inflight: Promise<boolean> | null = null;
  let bootstrapped: Promise<void> | null = null;

  function hold(grant: StaffAccessGrant): void {
    accessToken = grant.accessToken;
    expiresAt = now() + grant.expiresIn * 1000;
    status = 'authenticated';
  }

  function clear(): void {
    accessToken = null;
    expiresAt = 0;
    staff = null;
    status = 'anonymous';
  }

  function isExpiringSoon(): boolean {
    return accessToken == null || expiresAt - now() < EXPIRY_MARGIN_MS;
  }

  function failSoft(): boolean {
    if (accessToken == null) {
      status = 'anonymous';
    }

    return false;
  }

  async function callRefresh(): Promise<boolean> {
    try {
      hold(await deps.authApi.refresh());

      return true;
    } catch (error) {
      if (error instanceof StaffApiError && error.status === 401) {
        clear();

        return false;
      }

      return failSoft();
    }
  }

  function refresh(): Promise<boolean> {
    if (inflight != null) {
      return inflight;
    }

    const run = locks == null ? callRefresh() : locks.request(LOCK_NAME, callRefresh).catch(failSoft);
    inflight = run.finally(() => {
      inflight = null;
    });

    return inflight;
  }

  async function runBootstrap(): Promise<void> {
    if (!(await refresh()) || accessToken == null) {
      return;
    }

    try {
      staff = await fetchMe(accessToken);
    } catch {
      staff = null;
    }
  }

  function bootstrap(): Promise<void> {
    bootstrapped ??= runBootstrap();

    return bootstrapped;
  }

  async function login(email: string, password: string): Promise<void> {
    const grant = await deps.authApi.login(email, password);

    hold(grant);
    staff = grant.staff;
  }

  async function logout(): Promise<void> {
    await deps.authApi.logout().catch(() => undefined);
    clear();
  }

  return {
    get status(): StaffSessionStatus {
      return status;
    },
    get staff(): SessionStaff | null {
      return staff;
    },
    bootstrap,
    login,
    logout,
    refresh,
    getAccessToken: () => accessToken,
    isExpiringSoon,
  };
}

export const staffSession: StaffSession = createStaffSession({
  authApi: createStaffAuthApi(),
  locks: typeof navigator !== 'undefined' && 'locks' in navigator ? navigator.locks : null,
});
