import { errorCode } from '../auth/error-code.ts';
import { StaffApiError } from './staff-auth-types.ts';
import type { StaffAccessGrant, StaffAuthGrant } from './staff-auth-types.ts';

export interface StaffAuthApi {
  login(email: string, password: string): Promise<StaffAuthGrant>;
  refresh(): Promise<StaffAccessGrant>;
  logout(): Promise<void>;
}

export interface StaffAuthApiOptions {
  fetchImpl?: typeof fetch;
}

async function send<T>(options: StaffAuthApiOptions, path: string, body?: unknown): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const init: RequestInit =
    body === undefined
      ? { method: 'POST', credentials: 'same-origin' }
      : {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        };
  let response: Response;

  try {
    response = await fetchImpl(path, init);
  } catch {
    throw new StaffApiError(0, 'request_failed');
  }

  if (!response.ok) {
    throw new StaffApiError(response.status, await errorCode(response));
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function createStaffAuthApi(options: StaffAuthApiOptions = {}): StaffAuthApi {
  return {
    login: (email, password) => send(options, '/staff/session/login', { email, password }),
    refresh: () => send(options, '/staff/session/refresh'),
    async logout(): Promise<void> {
      try {
        await (options.fetchImpl ?? fetch)('/staff/session/logout', {
          method: 'POST',
          credentials: 'same-origin',
        });
      } catch {
        return;
      }
    },
  };
}
