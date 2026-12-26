import type { Mock } from 'vitest';
import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { createAccountProfileApi } from './account-profile-api.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const BODY = { country: 'ES', countryPublic: true };
const FAILED = { ok: false, status: 502, code: 'request_failed' };

describe('createAccountProfileApi', () => {
  let fetchImpl: Mock<typeof fetch>;

  beforeEach(() => {
    fetchImpl = vi.fn<typeof fetch>();
  });

  describe('get', () => {
    describe('when the request succeeds', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(jsonResponse(BODY));
      });

      it('sends a GET to the profile endpoint', async () => {
        await createAccountProfileApi('http://api.test', fetchImpl).get();

        expect(fetchImpl).toHaveBeenCalledWith('http://api.test/athletes/me/profile', { method: 'GET' });
      });

      it('returns the settings', async () => {
        await expect(createAccountProfileApi('http://api.test', fetchImpl).get()).resolves.toEqual({
          ok: true,
          value: BODY,
        });
      });
    });

    describe('when the country is null', () => {
      it('accepts the settings', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ country: null, countryPublic: false }));

        await expect(createAccountProfileApi('http://api.test', fetchImpl).get()).resolves.toEqual({
          ok: true,
          value: { country: null, countryPublic: false },
        });
      });
    });

    describe.each([
      ['a numeric country', { country: 5, countryPublic: false }],
      ['a missing country', { countryPublic: false }],
      ['a non-boolean flag', { country: 'ES', countryPublic: 'yes' }],
      ['a null body', null],
    ])('when the response has %s', (_label, body) => {
      it('maps to REQUEST_FAILED', async () => {
        fetchImpl.mockResolvedValue(jsonResponse(body));

        await expect(createAccountProfileApi('http://api.test', fetchImpl).get()).resolves.toEqual(FAILED);
      });
    });

    describe('when the response is not 2xx', () => {
      it('maps the status and error code', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'athlete_not_found' }, 404));

        await expect(createAccountProfileApi('http://api.test', fetchImpl).get()).resolves.toEqual({
          ok: false,
          status: 404,
          code: 'athlete_not_found',
        });
      });
    });

    describe('when the session is gone', () => {
      it('maps to not_authenticated', async () => {
        fetchImpl.mockRejectedValue(new NotAuthenticatedError());

        await expect(createAccountProfileApi('http://api.test', fetchImpl).get()).resolves.toEqual({
          ok: false,
          status: 401,
          code: 'not_authenticated',
        });
      });
    });
  });

  describe('update', () => {
    describe('when the request succeeds', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(jsonResponse(BODY));
      });

      it('sends a PATCH with only the provided keys', async () => {
        await createAccountProfileApi('http://api.test', fetchImpl).update({ countryPublic: true });

        expect(fetchImpl).toHaveBeenCalledWith('http://api.test/athletes/me/profile', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: '{"countryPublic":true}',
        });
      });

      it('returns the new settings', async () => {
        await expect(createAccountProfileApi('http://api.test', fetchImpl).update({ country: 'ES' })).resolves.toEqual({
          ok: true,
          value: BODY,
        });
      });
    });

    describe.each(['country_required_for_public', 'country_invalid', 'profile_update_empty'])(
      'when the API answers %s',
      (code) => {
        it('surfaces the code', async () => {
          fetchImpl.mockResolvedValue(jsonResponse({ message: code }, 400));

          await expect(
            createAccountProfileApi('http://api.test', fetchImpl).update({ countryPublic: true }),
          ).resolves.toEqual({ ok: false, status: 400, code });
        });
      },
    );
  });
});
