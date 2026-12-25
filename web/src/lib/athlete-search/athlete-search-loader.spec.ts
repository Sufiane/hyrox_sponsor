import type { AthleteSearchApi } from './athlete-search-api.ts';
import { loadAthleteSearch } from './athlete-search-loader.ts';
import { athletePage } from './test-fixtures.ts';

function apiReturning(result: Awaited<ReturnType<AthleteSearchApi['search']>>): AthleteSearchApi {
  return { search: vi.fn().mockResolvedValue(result) };
}

describe('loadAthleteSearch', () => {
  describe('when the api answers ok', () => {
    it('returns ok with the page and parsed params', async () => {
      const page = athletePage();
      const data = await loadAthleteSearch(apiReturning({ ok: true, value: page }), new URLSearchParams('q=sam'));

      expect(data).toMatchObject({ status: 'ok', page, params: { q: 'sam' } });
    });
  });

  describe('when the url has junk params', () => {
    it('sends only the parsed params to the api', async () => {
      const api = apiReturning({ ok: true, value: athletePage() });

      await loadAthleteSearch(api, new URLSearchParams('division=NOPE&q=sam'));

      expect(api.search).toHaveBeenCalledWith(expect.objectContaining({ q: 'sam', division: null }));
    });
  });

  describe.each([
    [429, 'rate_limited'],
    [400, 'invalid'],
    [502, 'unavailable'],
    [500, 'unavailable'],
  ])('when the api answers %i', (status, expected) => {
    it(`returns ${expected} without a page`, async () => {
      const data = await loadAthleteSearch(apiReturning({ ok: false, status, code: 'x' }), new URLSearchParams());

      expect(data).toMatchObject({ status: expected, page: null });
    });
  });

  describe('when the request itself failed', () => {
    it('returns unavailable and does not throw', async () => {
      const api: AthleteSearchApi = {
        search: vi.fn().mockResolvedValue({ ok: false, status: 502, code: 'request_failed' }),
      };

      await expect(loadAthleteSearch(api, new URLSearchParams())).resolves.toMatchObject({ status: 'unavailable' });
    });
  });
});
