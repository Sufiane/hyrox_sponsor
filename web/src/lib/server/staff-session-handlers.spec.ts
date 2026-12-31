import type { BackendStaffAuth } from './backend-staff-auth.ts';
import { createFakeJar } from './fake-jar.ts';
import { createStaffSessionHandlers } from './staff-session-handlers.ts';

const STAFF = { id: '1', name: 'S', email: 's@b.co' };
const AUTH_PAYLOAD = {
  accessToken: 'access',
  refreshToken: 'secret-refresh',
  expiresIn: 900,
  staff: STAFF,
};
const CONFIG = { secure: true, maxAgeSeconds: 2_592_000 };

function jsonRequest(body: unknown): Request {
  return new Request('http://web.test/staff/session/login', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function createBackend(): { [Key in keyof BackendStaffAuth]: ReturnType<typeof vi.fn> } {
  return {
    login: vi.fn(),
    requestPasswordReset: vi.fn(),
    confirmPasswordReset: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
  };
}

describe('createStaffSessionHandlers', () => {
  let backend: ReturnType<typeof createBackend>;
  let handlers: ReturnType<typeof createStaffSessionHandlers>;

  beforeEach(() => {
    backend = createBackend();
    handlers = createStaffSessionHandlers({ backend: backend as unknown as BackendStaffAuth, ...CONFIG });
  });

  describe('login', () => {
    describe('when the backend accepts the credentials', () => {
      it('sets the staff cookie and returns the grant without the refresh token', async () => {
        backend.login.mockResolvedValue({ ok: true, value: AUTH_PAYLOAD });
        const jar = createFakeJar();

        const response = await handlers.login(jsonRequest({ email: 's@b.co', password: 'pw' }), jar, null);

        expect(response.status).toBe(200);
        expect(jar.sets[0]).toMatchObject({
          name: 'hyrox_staff_refresh',
          value: 'secret-refresh',
          options: { path: '/staff/session', httpOnly: true, sameSite: 'strict', secure: true, maxAge: 2_592_000 },
        });
        const body = await response.json();
        expect(body).toEqual({ accessToken: 'access', expiresIn: 900, staff: STAFF });
        expect(JSON.stringify(body)).not.toContain('secret-refresh');
      });
    });

    describe('when the backend rejects the credentials', () => {
      it('passes status and code through without a cookie', async () => {
        backend.login.mockResolvedValue({ ok: false, status: 401, code: 'invalid_credentials' });
        const jar = createFakeJar();

        const response = await handlers.login(jsonRequest({ email: 's@b.co', password: 'x' }), jar, null);

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({ statusCode: 401, message: 'invalid_credentials' });
        expect(jar.sets).toEqual([]);
      });
    });

    describe('when the body is not valid json', () => {
      it('answers 400 validation_failed', async () => {
        const response = await handlers.login(jsonRequest('{oops'), createFakeJar(), null);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(backend.login).not.toHaveBeenCalled();
      });
    });

    describe('when email or password is not a string', () => {
      it('answers 400 validation_failed', async () => {
        const response = await handlers.login(jsonRequest({ email: 1 }), createFakeJar(), null);

        expect(response.status).toBe(400);
        expect(backend.login).not.toHaveBeenCalled();
      });
    });
  });

  describe('refresh', () => {
    describe('when there is no cookie', () => {
      it('answers 401 invalid_refresh_token', async () => {
        const response = await handlers.refresh(createFakeJar(), null);

        expect(response.status).toBe(401);
        expect(await response.json()).toMatchObject({ message: 'invalid_refresh_token' });
        expect(backend.refresh).not.toHaveBeenCalled();
      });
    });

    describe('when the backend rotates the token', () => {
      it('rewrites the cookie and returns only the access grant', async () => {
        backend.refresh.mockResolvedValue({
          ok: true,
          value: { accessToken: 'new', refreshToken: 'rotated-secret', expiresIn: 900 },
        });
        const jar = createFakeJar('old');

        const response = await handlers.refresh(jar, null);

        expect(backend.refresh).toHaveBeenCalledWith('old', null);
        expect(jar.sets[0]).toMatchObject({ name: 'hyrox_staff_refresh', value: 'rotated-secret' });
        const body = await response.json();
        expect(body).toEqual({ accessToken: 'new', expiresIn: 900 });
        expect(JSON.stringify(body)).not.toContain('rotated-secret');
      });
    });

    describe('when the backend answers 401', () => {
      it('clears the cookie and answers 401', async () => {
        backend.refresh.mockResolvedValue({
          ok: false,
          status: 401,
          code: 'invalid_refresh_token',
        });
        const jar = createFakeJar('old');

        const response = await handlers.refresh(jar, null);

        expect(response.status).toBe(401);
        expect(jar.deletes).toHaveLength(1);
      });
    });

    describe('when the backend is unreachable', () => {
      it('passes the status through and keeps the cookie', async () => {
        backend.refresh.mockResolvedValue({ ok: false, status: 502, code: 'request_failed' });
        const jar = createFakeJar('old');

        const response = await handlers.refresh(jar, null);

        expect(response.status).toBe(502);
        expect(jar.deletes).toEqual([]);
      });
    });
  });

  describe('logout', () => {
    describe('when a cookie is present', () => {
      it('revokes the token, clears the cookie and answers 204', async () => {
        const jar = createFakeJar('old');

        const response = await handlers.logout(jar, null);

        expect(backend.logout).toHaveBeenCalledWith('old', null);
        expect(jar.deletes).toHaveLength(1);
        expect(response.status).toBe(204);
      });
    });

    describe('when there is no cookie', () => {
      it('still clears and answers 204 without calling the backend', async () => {
        const jar = createFakeJar();

        const response = await handlers.logout(jar, null);

        expect(backend.logout).not.toHaveBeenCalled();
        expect(jar.deletes).toHaveLength(1);
        expect(response.status).toBe(204);
      });
    });
  });

  describe('client IP forwarding', () => {
    const CLIENT_IP = '203.0.113.7';

    describe('when a client IP is given', () => {
      it('passes it to the backend on login', async () => {
        backend.login.mockResolvedValue({ ok: false, status: 401, code: 'invalid_credentials' });

        await handlers.login(jsonRequest({ email: 's@b.co', password: 'pw' }), createFakeJar(), CLIENT_IP);

        expect(backend.login).toHaveBeenCalledWith('s@b.co', 'pw', CLIENT_IP);
      });

      it('passes it to the backend on refresh', async () => {
        backend.refresh.mockResolvedValue({ ok: false, status: 502, code: 'request_failed' });

        await handlers.refresh(createFakeJar('old'), CLIENT_IP);

        expect(backend.refresh).toHaveBeenCalledWith('old', CLIENT_IP);
      });

      it('passes it to the backend on logout', async () => {
        await handlers.logout(createFakeJar('old'), CLIENT_IP);

        expect(backend.logout).toHaveBeenCalledWith('old', CLIENT_IP);
      });
    });
  });

  describe('requestPasswordReset', () => {
    describe('when the backend accepts the request', () => {
      it('answers 202 without touching the refresh cookie', async () => {
        backend.requestPasswordReset.mockResolvedValue({ ok: true, value: { status: 'password_reset_requested' } });

        const response = await handlers.requestPasswordReset(jsonRequest({ email: 's@b.co' }), '203.0.113.7');

        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'password_reset_requested' });
        expect(backend.requestPasswordReset).toHaveBeenCalledWith('s@b.co', '203.0.113.7');
      });
    });

    describe('when the backend rejects the request', () => {
      it('passes status and code through', async () => {
        backend.requestPasswordReset.mockResolvedValue({ ok: false, status: 429, code: 'rate_limited' });

        const response = await handlers.requestPasswordReset(jsonRequest({ email: 's@b.co' }), null);

        expect(response.status).toBe(429);
        expect(await response.json()).toMatchObject({ message: 'rate_limited' });
      });
    });

    describe('when the email is not a string', () => {
      it('answers 400 validation_failed without calling the backend', async () => {
        const response = await handlers.requestPasswordReset(jsonRequest({ email: 1 }), null);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(backend.requestPasswordReset).not.toHaveBeenCalled();
      });
    });
  });

  describe('confirmPasswordReset', () => {
    describe('when the backend accepts the reset', () => {
      it('answers 204 with no-store and forwards the client IP', async () => {
        backend.confirmPasswordReset.mockResolvedValue({ ok: true, value: undefined });

        const response = await handlers.confirmPasswordReset(
          jsonRequest({ token: 'raw-token', newPassword: 'new-password-1' }),
          '203.0.113.7',
        );

        expect(response.status).toBe(204);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.text()).toBe('');
        expect(backend.confirmPasswordReset).toHaveBeenCalledWith('raw-token', 'new-password-1', '203.0.113.7');
      });
    });

    describe('when the backend rejects the token', () => {
      it('passes status and code through', async () => {
        backend.confirmPasswordReset.mockResolvedValue({
          ok: false,
          status: 400,
          code: 'password_reset_token_invalid',
        });

        const response = await handlers.confirmPasswordReset(
          jsonRequest({ token: 'stale', newPassword: 'new-password-1' }),
          null,
        );

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'password_reset_token_invalid' });
      });
    });

    describe('when a field is missing or not a string', () => {
      it.each([{ token: 'raw-token' }, { newPassword: 'new-password-1' }, { token: 1, newPassword: 'x' }])(
        'answers 400 validation_failed without calling the backend',
        async (body) => {
          const response = await handlers.confirmPasswordReset(jsonRequest(body), null);

          expect(response.status).toBe(400);
          expect(await response.json()).toMatchObject({ message: 'validation_failed' });
          expect(backend.confirmPasswordReset).not.toHaveBeenCalled();
        },
      );
    });
  });
});
