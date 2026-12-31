import { createBackendStaffAuth } from './backend-staff-auth.ts';

const BASE_URL = 'http://api.test';
const TOKENS = { accessToken: 'access', refreshToken: 'refresh', expiresIn: 900 };

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createBackendStaffAuth', () => {
  let fetchImpl: ReturnType<typeof vi.fn>;

  function backend(): ReturnType<typeof createBackendStaffAuth> {
    return createBackendStaffAuth({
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
          staff: { id: '1', name: 'S', email: 's@b.co' },
        };
        fetchImpl.mockResolvedValue(jsonResponse(payload, 200));

        const result = await backend().login('s@b.co', 'secret', null);

        expect(result).toEqual({ ok: true, value: payload });
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/staff/auth/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 's@b.co', password: 'secret' }),
        });
      });
    });

    describe('when the backend answers 401', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'invalid_credentials' }, 401));

        await expect(backend().login('s@b.co', 'bad', null)).resolves.toEqual({
          ok: false,
          status: 401,
          code: 'invalid_credentials',
        });
      });
    });

    describe('when the network rejects', () => {
      it('returns a 502 request_failed', async () => {
        fetchImpl.mockRejectedValue(new Error('down'));

        await expect(backend().login('s@b.co', 'x', null)).resolves.toEqual({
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
        `${BASE_URL}/staff/auth/refresh`,
        expect.objectContaining({ body: JSON.stringify({ refreshToken: 'old' }) }),
      );
    });

    describe('when the backend answers 401', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'invalid_refresh_token' }, 401));

        await expect(backend().refresh('old', null)).resolves.toEqual({
          ok: false,
          status: 401,
          code: 'invalid_refresh_token',
        });
      });
    });
  });

  describe('logout', () => {
    describe('when the backend answers 204', () => {
      it('posts the refresh token', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        await backend().logout('old', null);

        expect(fetchImpl).toHaveBeenCalledWith(
          `${BASE_URL}/staff/auth/logout`,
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
    function callWith(method: string, clientIp: string | null): Promise<unknown> {
      const api = backend();

      switch (method) {
        case 'login':
          return api.login('s@b.co', 'pw', clientIp);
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
      it.each(['login', 'refresh', 'logout'])('sends it on %s', async (method) => {
        await callWith(method, '203.0.113.7');

        expect(fetchImpl.mock.calls[0][1].headers).toEqual({
          'Content-Type': 'application/json',
          'X-Forwarded-For': '203.0.113.7',
        });
      });
    });

    describe('when the client IP is null', () => {
      it.each(['login', 'refresh', 'logout'])('omits the header on %s', async (method) => {
        await callWith(method, null);

        expect(fetchImpl.mock.calls[0][1].headers).toEqual({
          'Content-Type': 'application/json',
        });
      });
    });
  });

  describe('requestPasswordReset', () => {
    describe('when the backend answers 202', () => {
      it('posts the email to the staff path and forwards the client IP', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'password_reset_requested' }, 202));

        const result = await backend().requestPasswordReset('s@b.co', '203.0.113.7');

        expect(result).toEqual({ ok: true, value: { status: 'password_reset_requested' } });
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/staff/auth/password-reset/request`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.7' },
          body: JSON.stringify({ email: 's@b.co' }),
        });
      });
    });

    describe('when the backend answers 429', () => {
      it('returns the status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'ThrottlerException' }, 429));

        await expect(backend().requestPasswordReset('s@b.co', null)).resolves.toMatchObject({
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
        expect(fetchImpl).toHaveBeenCalledWith(`${BASE_URL}/staff/auth/password-reset/confirm`, {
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
  });
});
