import type { PasswordResetRequestedResult } from '@hyrox-sponsor/shared/password-reset';
import { AuthApiError } from './auth-types.ts';
import type { AccessGrant, AuthGrant, SignupInput, VerificationPendingResult } from './auth-types.ts';
import { errorCode } from './error-code.ts';

export interface AuthApi {
  login(email: string, password: string): Promise<AuthGrant>;
  signup(input: SignupInput): Promise<VerificationPendingResult>;
  verifyEmail(token: string): Promise<void>;
  resendVerification(email: string): Promise<VerificationPendingResult>;
  requestPasswordReset(email: string): Promise<PasswordResetRequestedResult>;
  confirmPasswordReset(token: string, newPassword: string): Promise<void>;
  refresh(): Promise<AccessGrant>;
  logout(): Promise<void>;
}

export interface AuthApiOptions {
  fetchImpl?: typeof fetch;
}

async function send<T>(options: AuthApiOptions, path: string, body?: unknown): Promise<T> {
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
    throw new AuthApiError(0, 'request_failed');
  }

  if (!response.ok) {
    throw new AuthApiError(response.status, await errorCode(response));
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function createAuthApi(options: AuthApiOptions = {}): AuthApi {
  return {
    login: (email, password) => send(options, '/session/login', { email, password }),
    signup: (input) => send(options, '/session/signup', input),
    verifyEmail: (token) => send(options, '/session/verify-email', { token }),
    resendVerification: (email) => send(options, '/session/resend-verification', { email }),
    requestPasswordReset: (email) => send(options, '/session/password-reset/request', { email }),
    confirmPasswordReset: (token, newPassword) =>
      send(options, '/session/password-reset/confirm', { token, newPassword }),
    refresh: () => send(options, '/session/refresh'),

    async logout(): Promise<void> {
      try {
        await (options.fetchImpl ?? fetch)('/session/logout', {
          method: 'POST',
          credentials: 'same-origin',
        });
      } catch {
        return;
      }
    },
  };
}
