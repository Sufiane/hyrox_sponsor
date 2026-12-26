import type { AthleteProfile, AthleteProfileApi } from './athlete-profile-api.ts';
import { loadProfilePage } from './profile-loader.ts';

const PROFILE: AthleteProfile = {
  displayName: 'Sam K.',
  country: 'ES',
  trust: { score: 65, band: 'good' },
  lifetimeSponsorshipCents: 0,
  entriesTruncated: false,
  entries: [],
};

function apiReturning(result: Awaited<ReturnType<AthleteProfileApi['getProfile']>>): AthleteProfileApi {
  return { getProfile: vi.fn().mockResolvedValue(result) };
}

async function statusOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (thrown: { status?: number }) => thrown.status,
  );
}

describe('loadProfilePage', () => {
  describe('when the api succeeds', () => {
    it('returns the profile', async () => {
      const api = apiReturning({ ok: true, value: PROFILE });

      expect(await loadProfilePage(api, 'a1')).toEqual(PROFILE);
      expect(api.getProfile).toHaveBeenCalledWith('a1');
    });
  });

  describe('when the api returns 404', () => {
    it('throws a 404 error', async () => {
      const api = apiReturning({ ok: false, status: 404, code: 'athlete_not_found' });

      expect(await statusOf(loadProfilePage(api, 'a1'))).toBe(404);
    });
  });

  describe('when the api returns 400', () => {
    it('throws a 404 error', async () => {
      const api = apiReturning({ ok: false, status: 400, code: 'bad_request' });

      expect(await statusOf(loadProfilePage(api, 'a1'))).toBe(404);
    });
  });

  describe('when the api is down', () => {
    it('throws a 502 error', async () => {
      const api = apiReturning({ ok: false, status: 502, code: 'request_failed' });

      expect(await statusOf(loadProfilePage(api, 'a1'))).toBe(502);
    });
  });
});
