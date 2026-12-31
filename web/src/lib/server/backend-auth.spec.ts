import { TOS_VERSION } from '@hyrox-sponsor/shared/tos-version';
import { createBackendAuth } from './backend-auth.ts';

const BASE_URL = 'http://api.test';
const TOKENS = { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 };

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createBackendAuth', () => {
  let fetchImpl: ReturnType<typeof vi.fn>;

  function backend(): ReturnType<typeof createBackendAuth> {
    return createBackendAuth({
      baseUrl: BASE_URL,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
  }

  beforeEach(() => {
    fetchImpl = vi.fn();
  });

  describe('login', () => {
    describe('when the backend answers 200', () => {
      it('posts credentials and returns the payload', async () => {
        const payload = {
          ...TOKENS,
          athlete: { id: '1', name: 'A', email: 'a@b.co', isAdult: true, emailVerified: true },
        };
        fetchImpl.mockResolvedValue(jsonResponse(payload, 200));

        const result = await backend().login('a@b.co', 'secret', null);

        expect(result).toEqual({ ok: true, value: payload });
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@b.co', password: 'secret' }),
        });
      });
    });

    describe('when the backend answers 401', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'invalid_credentials' }, 401));

        await expect(backend().login('a@b.co', 'bad', null)).resolves.toEqual({
          ok: false,
          status: 401,
          code: 'invalid_credentials',
        });
      });
    });

    describe('when the network rejects', () => {
      it('returns a 502 request_failed', async () => {
        fetchImpl.mockRejectedValue(new Error('down'));

        await expect(backend().login('a@b.co', 'x', null)).resolves.toEqual({
          ok: false,
          status: 502,
          code: 'request_failed',
        });
      });
    });
  });

  describe('signup', () => {
    describe('when the backend answers 202', () => {
      it('returns the verification pending payload', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'verification_pending' }, 202));

        const result = await backend().signup(
          {
            name: 'A',
            email: 'a@b.co',
            password: 'longenough1',
            adultAttested: true,
            tosVersion: TOS_VERSION,
          },
          null,
        );

        expect(result).toEqual({ ok: true, value: { status: 'verification_pending' } });
        expect(fetchImpl.mock.calls[0][0]).toBe(`${BASE_URL}/auth/signup`);
      });
    });

    describe('when the backend answers 403', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'email_not_verified' }, 403));

        await expect(
          backend().signup(
            {
              name: 'A',
              email: 'a@b.co',
              password: 'longenough1',
              adultAttested: true,
              tosVersion: TOS_VERSION,
            },
            null,
          ),
        ).resolves.toEqual({ ok: false, status: 403, code: 'email_not_verified' });
      });
    });
  });

  describe('verifyEmail', () => {
    describe('when the backend answers 204', () => {
      it('returns ok without a payload', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        const result = await backend().verifyEmail('raw-token', null);

        expect(result).toEqual({ ok: true, value: undefined });
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/auth/verify-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: 'raw-token' }),
        });
      });
    });

    describe('when the backend answers 400', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'verification_token_invalid' }, 400));

        await expect(backend().verifyEmail('stale', null)).resolves.toEqual({
          ok: false,
          status: 400,
          code: 'verification_token_invalid',
        });
      });
    });

    describe('when the network rejects', () => {
      it('returns a 502 request_failed', async () => {
        fetchImpl.mockRejectedValue(new Error('down'));

        await expect(backend().verifyEmail('raw-token', null)).resolves.toEqual({
          ok: false,
          status: 502,
          code: 'request_failed',
        });
      });
    });
  });

  describe('resendVerification', () => {
    describe('when the backend answers 202', () => {
      it('returns the verification pending payload', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'verification_pending' }, 202));

        const result = await backend().resendVerification('a@b.co', null);

        expect(result).toEqual({ ok: true, value: { status: 'verification_pending' } });
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/auth/verification-email/resend`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'a@b.co' }),
        });
      });
    });
  });

  describe('requestPasswordReset', () => {
    describe('when the backend answers 202', () => {
      it('posts the email and returns the requested status', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'password_reset_requested' }, 202));

        const result = await backend().requestPasswordReset('a@b.co', '203.0.113.7');

        expect(result).toEqual({ ok: true, value: { status: 'password_reset_requested' } });
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/auth/password-reset/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
          body: JSON.stringify({ email: 'a@b.co' }),
        });
      });
    });

    describe('when the backend answers 429', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'ThrottlerException' }, 429));

        await expect(backend().requestPasswordReset('a@b.co', null)).resolves.toMatchObject({
          ok: false,
          status: 429,
        });
      });
    });
  });

  describe('confirmPasswordReset', () => {
    describe('when the backend answers 204', () => {
      it('posts token and new password and returns ok without a payload', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        const result = await backend().confirmPasswordReset('raw-token', 'new-password-1', null);

        expect(result).toEqual({ ok: true, value: undefined });
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/auth/password-reset/confirm`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: 'raw-token', newPassword: 'new-password-1' }),
        });
      });
    });

    describe('when the backend answers 400', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'password_reset_token_invalid' }, 400));

        await expect(backend().confirmPasswordReset('stale', 'new-password-1', null)).resolves.toEqual({
          ok: false,
          status: 400,
          code: 'password_reset_token_invalid',
        });
      });
    });

    describe('when the network rejects', () => {
      it('returns a 502 request_failed', async () => {
        fetchImpl.mockRejectedValue(new Error('down'));

        await expect(backend().confirmPasswordReset('t', 'new-password-1', null)).resolves.toEqual({
          ok: false,
          status: 502,
          code: 'request_failed',
        });
      });
    });
  });

  describe('refresh', () => {
    it('posts the refresh token', async () => {
      fetchImpl.mockResolvedValue(jsonResponse(TOKENS, 200));

      await backend().refresh('old', null);

      expect(fetchImpl).toHaveBeenCalledWith(
        `${BASE_URL}/auth/refresh`,
        expect.objectContaining({ body: JSON.stringify({ refreshToken: 'old' }) }),
      );
    });
  });

  describe('logout', () => {
    describe('when the backend answers 204', () => {
      it('posts the refresh token', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        await backend().logout('old', null);

        expect(fetchImpl).toHaveBeenCalledWith(
          `${BASE_URL}/auth/logout`,
          expect.objectContaining({ body: JSON.stringify({ refreshToken: 'old' }) }),
        );
      });
    });

    describe('when the network rejects', () => {
      it('still resolves', async () => {
        fetchImpl.mockRejectedValue(new Error('down'));

        await expect(backend().logout('old', null)).resolves.toBeUndefined();
      });
    });
  });

  describe('X-Forwarded-For', () => {
    const SIGNUP_INPUT = {
      name: 'A',
      email: 'a@b.co',
      password: 'longenough1',
      adultAttested: true,
      tosVersion: TOS_VERSION,
    };

    function callWith(method: string, clientIp: string | null): Promise<unknown> {
      const api = backend();

      switch (method) {
        case 'login':
          return api.login('a@b.co', 'pw', clientIp);
        case 'signup':
          return api.signup(SIGNUP_INPUT, clientIp);
        case 'verifyEmail':
          return api.verifyEmail('raw-token', clientIp);
        case 'resendVerification':
          return api.resendVerification('a@b.co', clientIp);
        case 'requestPasswordReset':
          return api.requestPasswordReset('a@b.co', clientIp);
        case 'confirmPasswordReset':
          return api.confirmPasswordReset('raw-token', 'new-password-1', clientIp);
        case 'refresh':
          return api.refresh('old', clientIp);
        default:
          return api.logout('old', clientIp);
      }
    }

    beforeEach(() => {
      fetchImpl.mockImplementation(async () => jsonResponse(TOKENS, 200));
    });

    describe('when a client IP is given', () => {
      it.each([
        'login',
        'signup',
        'verifyEmail',
        'resendVerification',
        'requestPasswordReset',
        'confirmPasswordReset',
        'refresh',
        'logout',
      ])('sends it on %s', async (method) => {
        await callWith(method, '203.0.113.7');

        expect(fetchImpl.mock.calls[0][1].headers).toEqual({
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.7',
        });
      });
    });

    describe('when the client IP is null', () => {
      it.each([
        'login',
        'signup',
        'verifyEmail',
        'resendVerification',
        'requestPasswordReset',
        'confirmPasswordReset',
        'refresh',
        'logout',
      ])('omits the header on %s', async (method) => {
        await callWith(method, null);

        expect(fetchImpl.mock.calls[0][1].headers).toEqual({
          'Content-Type': 'application/json',
        });
      });
    });
  });
});
