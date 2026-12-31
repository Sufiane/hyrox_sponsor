import type { PasswordResetRequestedResult } from '@hyrox-sponsor/shared/password-reset';
import { errorCode } from '../auth/error-code.ts';
import { StaffApiError } from './staff-auth-types.ts';

export interface StaffPasswordResetApi {
  request(email: string): Promise<PasswordResetRequestedResult>;
  confirm(token: string, newPassword: string): Promise<void>;
}

export interface StaffPasswordResetApiOptions {
  fetchImpl?: typeof fetch;
}

async function send<T>(options: StaffPasswordResetApiOptions, path: string, body: unknown): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;

  try {
    response = await fetchImpl(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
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

export function createStaffPasswordResetApi(options: StaffPasswordResetApiOptions = {}): StaffPasswordResetApi {
  return {
    request: (email) => send(options, '/staff/session/password-reset/request', { email }),
    confirm: (token, newPassword) => send(options, '/staff/session/password-reset/confirm', { token, newPassword }),
  };
}
