import type { Mock } from 'vitest';
import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { createTrustApi } from './trust-api.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

const BODY = {
  score: 70,
  band: 'good',
  banned: false,
  baseScore: 50,
  factors: [{ code: 'verified_entries', count: 2, points: 10 }],
};

describe('createTrustApi', () => {
  let fetchImpl: Mock<typeof fetch>;

  beforeEach(() => {
    fetchImpl = vi.fn<typeof fetch>();
  });

  describe('when the request succeeds', () => {
    beforeEach(() => {
      fetchImpl.mockResolvedValue(jsonResponse(BODY));
    });

    it('sends a GET to the trust endpoint', async () => {
      await createTrustApi('http://api.test', fetchImpl).fetchTrust();

      expect(fetchImpl).toHaveBeenCalledWith('http://api.test/athletes/me/trust', { method: 'GET' });
    });

    it('passes the trust fields through', async () => {
      await expect(createTrustApi('http://api.test', fetchImpl).fetchTrust()).resolves.toEqual({
        ok: true,
        value: BODY,
      });
    });
  });

  describe.each([
    ['an unknown band', { ...BODY, band: 'legendary' }],
    ['non-array factors', { ...BODY, factors: 'none' }],
    ['a missing banned flag', { ...BODY, banned: undefined }],
    ['a non-numeric score', { ...BODY, score: '70' }],
    ['a non-numeric base score', { ...BODY, baseScore: '50' }],
    ['a malformed factor', { ...BODY, factors: [{ code: 'verified_entries', count: '2', points: 10 }] }],
    ['a null factor', { ...BODY, factors: [null] }],
  ])('when the response has %s', (_label, body) => {
    it('maps to REQUEST_FAILED', async () => {
      fetchImpl.mockResolvedValue(jsonResponse(body));

      await expect(createTrustApi('http://api.test', fetchImpl).fetchTrust()).resolves.toEqual({
        ok: false,
        status: 502,
        code: 'request_failed',
      });
    });
  });

  describe('when the response is not 2xx', () => {
    it('returns the status and error code', async () => {
      fetchImpl.mockResolvedValue(jsonResponse({ message: 'invalid_token' }, 401));

      const result = await createTrustApi('http://api.test', fetchImpl).fetchTrust();

      expect(result).toMatchObject({ ok: false, status: 401 });
    });
  });

  describe('when the session is gone', () => {
    it('returns not_authenticated', async () => {
      fetchImpl.mockRejectedValue(new NotAuthenticatedError());

      await expect(createTrustApi('http://api.test', fetchImpl).fetchTrust()).resolves.toEqual({
        ok: false,
        status: 401,
        code: 'not_authenticated',
      });
    });
  });
});
