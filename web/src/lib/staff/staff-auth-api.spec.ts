import { createStaffAuthApi } from './staff-auth-api.ts';
import { StaffApiError } from './staff-auth-types.ts';

const STAFF = { id: '1', name: 'S', email: 's@b.co' };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createStaffAuthApi', () => {
  let fetchImpl: ReturnType<typeof vi.fn>;
  let api: ReturnType<typeof createStaffAuthApi>;

  beforeEach(() => {
    fetchImpl = vi.fn();
    api = createStaffAuthApi({ fetchImpl: fetchImpl as unknown as typeof fetch });
  });

  describe('login', () => {
    describe('when the BFF answers 200', () => {
      it('posts credentials and returns the grant', async () => {
        const grant = { accessToken: 'a', expiresIn: 900, staff: STAFF };
        fetchImpl.mockResolvedValue(jsonResponse(grant));

        await expect(api.login('s@b.co', 'pw')).resolves.toEqual(grant);
        expect(fetchImpl).toHaveBeenCalledWith('/staff/session/login', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 's@b.co', password: 'pw' }),
        });
      });
    });

    describe('when the BFF answers 401', () => {
      it('throws a StaffApiError with status and code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'invalid_credentials' }, 401));

        await expect(api.login('s@b.co', 'bad')).rejects.toMatchObject({
          status: 401,
          code: 'invalid_credentials',
        });
      });
    });

    describe('when the network rejects', () => {
      it('throws StaffApiError(0, request_failed)', async () => {
        fetchImpl.mockRejectedValue(new TypeError('offline'));

        const error = await api.login('s@b.co', 'pw').catch((caught: unknown) => caught);

        expect(error).toBeInstanceOf(StaffApiError);
        expect(error).toMatchObject({ status: 0, code: 'request_failed' });
      });
    });
  });

  describe('refresh', () => {
    describe('when the BFF answers 200', () => {
      it('posts without a body and returns the grant', async () => {
        const grant = { accessToken: 'a', expiresIn: 900 };
        fetchImpl.mockResolvedValue(jsonResponse(grant));

        await expect(api.refresh()).resolves.toEqual(grant);
        expect(fetchImpl).toHaveBeenCalledWith('/staff/session/refresh', {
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
    describe('when the BFF answers 204', () => {
      it('posts without throwing', async () => {
        fetchImpl.mockResolvedValue(new Response(null, { status: 204 }));

        await expect(api.logout()).resolves.toBeUndefined();
        expect(fetchImpl).toHaveBeenCalledWith('/staff/session/logout', {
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

    describe('when the BFF answers an error status', () => {
      it('still resolves', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'request_failed' }, 500));

        await expect(api.logout()).resolves.toBeUndefined();
      });
    });
  });
});
