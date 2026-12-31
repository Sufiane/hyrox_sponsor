import { TOS_VERSION } from '@hyrox-sponsor/shared/tos-version';
import type { BackendAuth } from './backend-auth.ts';
import { createFakeJar } from './fake-jar.ts';
import { createSessionHandlers } from './session-handlers.ts';

const ATHLETE = { id: '1', name: 'A', email: 'a@b.co', isAdult: true, emailVerified: true };
const AUTH_PAYLOAD = {
  accessToken: 'access',
  refreshToken: 'secret-refresh',
  expiresIn: 900,
  athlete: ATHLETE,
};
const SIGNUP_BODY = {
  name: 'A',
  email: 'a@b.co',
  password: 'longenough1',
  adultAttested: true,
  tosVersion: TOS_VERSION,
};
const CONFIG = { secure: true, maxAgeSeconds: 2_592_000 };

function jsonRequest(body: unknown): Request {
  return new Request('http://web.test/session/x', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function createBackend(): { [Key in keyof BackendAuth]: ReturnType<typeof vi.fn> } {
  return {
    login: vi.fn(),
    signup: vi.fn(),
    verifyEmail: vi.fn(),
    resendVerification: vi.fn(),
    requestPasswordReset: vi.fn(),
    confirmPasswordReset: vi.fn(),
    refresh: vi.fn(),
    logout: vi.fn(),
  };
}

describe('createSessionHandlers', () => {
  let backend: ReturnType<typeof createBackend>;
  let handlers: ReturnType<typeof createSessionHandlers>;

  beforeEach(() => {
    backend = createBackend();
    handlers = createSessionHandlers({ backend: backend as unknown as BackendAuth, ...CONFIG });
  });

  describe('login', () => {
    describe('when the backend accepts the credentials', () => {
      it('sets the cookie and returns the grant without the refresh token', async () => {
        backend.login.mockResolvedValue({ ok: true, value: AUTH_PAYLOAD });
        const jar = createFakeJar();

        const response = await handlers.login(jsonRequest({ email: 'a@b.co', password: 'pw' }), jar, null);

        expect(response.status).toBe(200);
        expect(jar.sets[0]).toMatchObject({ name: 'hyrox_refresh', value: 'secret-refresh' });
        const body = await response.json();
        expect(body).toEqual({ accessToken: 'access', expiresIn: 900, athlete: ATHLETE });
        expect(JSON.stringify(body)).not.toContain('secret-refresh');
      });
    });

    describe('when the backend rejects the credentials', () => {
      it('passes status and code through without a cookie', async () => {
        backend.login.mockResolvedValue({ ok: false, status: 401, code: 'invalid_credentials' });
        const jar = createFakeJar();

        const response = await handlers.login(jsonRequest({ email: 'a@b.co', password: 'x' }), jar, null);

        expect(response.status).toBe(401);
        expect(await response.json()).toEqual({
          statusCode: 401,
          message: 'invalid_credentials',
        });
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

  describe('signup', () => {
    describe.each([
      ['missing', undefined],
      ['not a string', 7],
    ])('when tosVersion is %s', (_label, tosVersion) => {
      it('answers 400 validation_failed without calling the backend', async () => {
        const response = await handlers.signup(jsonRequest({ ...SIGNUP_BODY, tosVersion }), createFakeJar(), null);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(backend.signup).not.toHaveBeenCalled();
      });
    });

    describe('when the backend accepts the signup', () => {
      it('answers 202 verification_pending without a cookie', async () => {
        backend.signup.mockResolvedValue({ ok: true, value: { status: 'verification_pending' } });
        const jar = createFakeJar();

        const response = await handlers.signup(
          jsonRequest({
            name: 'A',
            email: 'a@b.co',
            password: 'longenough1',
            adultAttested: true,
            tosVersion: TOS_VERSION,
            confirmPassword: 'longenough1',
          }),
          jar,
          null,
        );

        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'verification_pending' });
        expect(jar.sets).toEqual([]);
        expect(backend.signup).toHaveBeenCalledWith(
          {
            name: 'A',
            email: 'a@b.co',
            password: 'longenough1',
            adultAttested: true,
            tosVersion: TOS_VERSION,
          },
          null,
        );
      });
    });

    describe('when the backend rejects the signup', () => {
      it('passes status and code through', async () => {
        backend.signup.mockResolvedValue({
          ok: false,
          status: 400,
          code: 'email_already_registered',
        });

        const response = await handlers.signup(jsonRequest(SIGNUP_BODY), createFakeJar(), null);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'email_already_registered' });
      });
    });
  });

  describe('verifyEmail', () => {
    describe('when the backend verifies the token', () => {
      it('answers 204 with no-store', async () => {
        backend.verifyEmail.mockResolvedValue({ ok: true, value: undefined });

        const response = await handlers.verifyEmail(jsonRequest({ token: 'raw-token' }), null);

        expect(response.status).toBe(204);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.text()).toBe('');
        expect(backend.verifyEmail).toHaveBeenCalledWith('raw-token', null);
      });
    });

    describe('when the backend rejects the token', () => {
      it('passes status and code through', async () => {
        backend.verifyEmail.mockResolvedValue({
          ok: false,
          status: 400,
          code: 'verification_token_invalid',
        });

        const response = await handlers.verifyEmail(jsonRequest({ token: 'stale' }), null);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'verification_token_invalid' });
      });
    });

    describe('when the token is not a string', () => {
      it('answers 400 validation_failed without calling the backend', async () => {
        const response = await handlers.verifyEmail(jsonRequest({ token: 7 }), null);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(backend.verifyEmail).not.toHaveBeenCalled();
      });
    });
  });

  describe('resendVerification', () => {
    describe('when the backend accepts the request', () => {
      it('answers 202 verification_pending', async () => {
        backend.resendVerification.mockResolvedValue({ ok: true, value: { status: 'verification_pending' } });

        const response = await handlers.resendVerification(jsonRequest({ email: 'a@b.co' }), null);

        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'verification_pending' });
        expect(backend.resendVerification).toHaveBeenCalledWith('a@b.co', null);
      });
    });

    describe('when the backend rejects the request', () => {
      it('passes status and code through', async () => {
        backend.resendVerification.mockResolvedValue({ ok: false, status: 429, code: 'rate_limited' });

        const response = await handlers.resendVerification(jsonRequest({ email: 'a@b.co' }), null);

        expect(response.status).toBe(429);
        expect(await response.json()).toMatchObject({ message: 'rate_limited' });
      });
    });

    describe('when the email is not a string', () => {
      it('answers 400 validation_failed without calling the backend', async () => {
        const response = await handlers.resendVerification(jsonRequest({ email: 1 }), null);

        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({ message: 'validation_failed' });
        expect(backend.resendVerification).not.toHaveBeenCalled();
      });
    });
  });

  describe('requestPasswordReset', () => {
    describe('when the backend accepts the request', () => {
      it('answers 202 password_reset_requested', async () => {
        backend.requestPasswordReset.mockResolvedValue({ ok: true, value: { status: 'password_reset_requested' } });

        const response = await handlers.requestPasswordReset(jsonRequest({ email: 'a@b.co' }), null);

        expect(response.status).toBe(202);
        expect(await response.json()).toEqual({ status: 'password_reset_requested' });
        expect(backend.requestPasswordReset).toHaveBeenCalledWith('a@b.co', null);
      });
    });

    describe('when the backend rejects the request', () => {
      it('passes status and code through', async () => {
        backend.requestPasswordReset.mockResolvedValue({ ok: false, status: 429, code: 'rate_limited' });

        const response = await handlers.requestPasswordReset(jsonRequest({ email: 'a@b.co' }), null);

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
      it('answers 204 with no-store', async () => {
        backend.confirmPasswordReset.mockResolvedValue({ ok: true, value: undefined });

        const response = await handlers.confirmPasswordReset(
          jsonRequest({ token: 'raw-token', newPassword: 'new-password-1' }),
          null,
        );

        expect(response.status).toBe(204);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.text()).toBe('');
        expect(backend.confirmPasswordReset).toHaveBeenCalledWith('raw-token', 'new-password-1', null);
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
        expect(jar.sets[0]).toMatchObject({ value: 'rotated-secret' });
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

        await handlers.login(jsonRequest({ email: 'a@b.co', password: 'pw' }), createFakeJar(), CLIENT_IP);

        expect(backend.login).toHaveBeenCalledWith('a@b.co', 'pw', CLIENT_IP);
      });

      it('passes it to the backend on signup', async () => {
        backend.signup.mockResolvedValue({ ok: false, status: 400, code: 'x' });

        await handlers.signup(jsonRequest(SIGNUP_BODY), createFakeJar(), CLIENT_IP);

        expect(backend.signup).toHaveBeenCalledWith(expect.any(Object), CLIENT_IP);
      });

      it('passes it to the backend on verifyEmail', async () => {
        backend.verifyEmail.mockResolvedValue({ ok: true, value: undefined });

        await handlers.verifyEmail(jsonRequest({ token: 'raw-token' }), CLIENT_IP);

        expect(backend.verifyEmail).toHaveBeenCalledWith('raw-token', CLIENT_IP);
      });

      it('passes it to the backend on resendVerification', async () => {
        backend.resendVerification.mockResolvedValue({ ok: false, status: 429, code: 'rate_limited' });

        await handlers.resendVerification(jsonRequest({ email: 'a@b.co' }), CLIENT_IP);

        expect(backend.resendVerification).toHaveBeenCalledWith('a@b.co', CLIENT_IP);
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

    describe('when the login body is malformed', () => {
      it('never calls the backend', async () => {
        const response = await handlers.login(jsonRequest({ email: 1 }), createFakeJar(), CLIENT_IP);

        expect(response.status).toBe(400);
        expect(backend.login).not.toHaveBeenCalled();
      });
    });
  });
});
