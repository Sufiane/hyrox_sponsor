import { TOS_VERSION } from '@hyrox-sponsor/shared/tos-version';
import { createAuthApi } from './auth-api.ts';
import { AuthApiError } from './auth-types.ts';

const ATHLETE = { id: '1', name: 'A', email: 'a@b.co', isAdult: true, emailVerified: true };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createAuthApi', () => {
  let fetchImpl: ReturnType<typeof vi.fn>;
  let api: ReturnType<typeof createAuthApi>;

  beforeEach(() => {
    fetchImpl = vi.fn();
    api = createAuthApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
  });

  describe('login', () => {
    describe('when the BFF answers 200', () => {
      it('posts credentials and returns the grant', async () => {
        const grant = { accessToken: 'a', expiresIn: 900, athlete: ATHLETE };
        fetchImpl.mockResolvedValue(jsonResponse(grant));

        await expect(api.login('a@b.co', 'pw')).resolves.toEqual(grant);
        expect(fetchImpl).toHaveBeenCalledWith('/session/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@b.co', password: 'pw' }),
        });
      });
    });

    describe('when the BFF answers 401', () => {
      it('throws an AuthApiError with status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'invalid_credentials' }, 401));

        await expect(api.login('a@b.co', 'bad')).rejects.toMatchObject({
          status: 401,
          code: 'invalid_credentials',
        });
      });
    });

    describe('when the network rejects', () => {
      it('throws AuthApiError(0, request_failed)', async () => {
        fetchImpl.mockRejectedValue(new TypeError('offline'));

        const error = await api.login('a@b.co', 'pw').catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(AuthApiError);
        expect(error).toMatchObject({ status: 0, code: 'request_failed' });
      });
    });
  });

  describe('signup', () => {
    describe('when the BFF answers 202', () => {
      it('sends the attestation and returns verification pending', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'verification_pending' }, 202));
        const input = {
          name: 'A',
          email: 'a@b.co',
          password: 'longenough1',
          adultAttested: true,
          tosVersion: TOS_VERSION,
        };

        await expect(api.signup(input)).resolves.toEqual({ status: 'verification_pending' });
        expect(fetchImpl).toHaveBeenCalledWith(
          '/session/signup',
          expect.objectContaining({ body: JSON.stringify(input) }),
        );
      });
    });
  });

  describe('verifyEmail', () => {
    describe('when the BFF answers 204', () => {
      it('posts the token and resolves undefined', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        await expect(api.verifyEmail('raw-token')).resolves.toBeUndefined();
        expect(fetchImpl).toHaveBeenCalledWith('/session/verify-email', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: 'raw-token' }),
        });
      });
    });

    describe('when the BFF answers 400', () => {
      it('throws verification_token_invalid', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'verification_token_invalid' }, 400));

        await expect(api.verifyEmail('stale')).rejects.toMatchObject({
          status: 400,
          code: 'verification_token_invalid',
        });
      });
    });
  });

  describe('resendVerification', () => {
    describe('when the BFF answers 202', () => {
      it('posts the email and returns verification pending', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'verification_pending' }, 202));

        await expect(api.resendVerification('a@b.co')).resolves.toEqual({ status: 'verification_pending' });
        expect(fetchImpl).toHaveBeenCalledWith('/session/resend-verification', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@b.co' }),
        });
      });
    });
  });

  describe('requestPasswordReset', () => {
    describe('when the BFF answers 202', () => {
      it('posts the email and returns the requested status', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'password_reset_requested' }, 202));

        await expect(api.requestPasswordReset('a@b.co')).resolves.toEqual({ status: 'password_reset_requested' });
        expect(fetchImpl).toHaveBeenCalledWith('/session/password-reset/request', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@b.co' }),
        });
      });
    });

    describe('when the BFF answers 429', () => {
      it('throws an AuthApiError with the status', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'ThrottlerException' }, 429));

        await expect(api.requestPasswordReset('a@b.co')).rejects.toMatchObject({ status: 429 });
      });
    });
  });

  describe('confirmPasswordReset', () => {
    describe('when the BFF answers 204', () => {
      it('posts token and new password and resolves undefined', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        await expect(api.confirmPasswordReset('raw-token', 'new-password-1')).resolves.toBeUndefined();
        expect(fetchImpl).toHaveBeenCalledWith('/session/password-reset/confirm', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: 'raw-token', newPassword: 'new-password-1' }),
        });
      });
    });

    describe('when the BFF answers 400', () => {
      it('throws password_reset_token_invalid', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'password_reset_token_invalid' }, 400));

        await expect(api.confirmPasswordReset('stale', 'new-password-1')).rejects.toMatchObject({
          status: 400,
          code: 'password_reset_token_invalid',
        });
      });
    });
  });

  describe('refresh', () => {
    describe('when the BFF answers 200', () => {
      it('posts without a body and returns the access grant', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ accessToken: 'b', expiresIn: 900 }));

        await expect(api.refresh()).resolves.toEqual({ accessToken: 'b', expiresIn: 900 });
        expect(fetchImpl).toHaveBeenCalledWith('/session/refresh', {
          method: 'POST',
          credentials: 'same-origin',
        });
      });
    });

    describe('when the BFF answers 401', () => {
      it('throws invalid_refresh_token', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'invalid_refresh_token' }, 401));

        await expect(api.refresh()).rejects.toMatchObject({
          status: 401,
          code: 'invalid_refresh_token',
        });
      });
    });
  });

  describe('logout', () => {
    describe('when the call succeeds', () => {
      it('posts to the BFF', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        await api.logout();

        expect(fetchImpl).toHaveBeenCalledWith('/session/logout', {
          method: 'POST',
          credentials: 'same-origin',
        });
      });
    });

    describe('when the network rejects', () => {
      it('still resolves', async () => {
        fetchImpl.mockRejectedValue(new TypeError('offline'));

        await expect(api.logout()).resolves.toBeUndefined();
      });
    });
  });
});
