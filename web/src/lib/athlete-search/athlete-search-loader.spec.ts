import type { AthleteSearchApi } from './athlete-search-api.ts';
import type { RaceListApi } from './athlete-search-loader.ts';
import { loadAthleteSearch } from './athlete-search-loader.ts';
import { athletePage, raceItem } from './test-fixtures.ts';

function apiReturning(result: Awaited<ReturnType<AthleteSearchApi['search']>>): AthleteSearchApi {
  return { search: vi.fn().mockResolvedValue(result) };
}

function racesReturning(...results: Awaited<ReturnType<RaceListApi['listRaces']>>[]): RaceListApi {
  const listRaces = vi.fn();

  for (const result of results) {
    listRaces.mockResolvedValueOnce(result);
  }

  return { listRaces };
}

const NO_RACES = racesReturning({ ok: true, value: { items: [], nextCursor: null } });

describe('loadAthleteSearch', () => {
  describe('when the api answers ok', () => {
    it('returns ok with the page and parsed params', async () => {
      const page = athletePage();
      const data = await loadAthleteSearch(
        apiReturning({ ok: true, value: page }),
        NO_RACES,
        new URLSearchParams('q=sam'),
      );

      expect(data).toMatchObject({ status: 'ok', page, params: { q: 'sam' } });
    });
  });

  describe('when the url has junk params', () => {
    it('sends only the parsed params to the api', async () => {
      const api = apiReturning({ ok: true, value: athletePage() });

      await loadAthleteSearch(api, NO_RACES, new URLSearchParams('division=NOPE&q=sam'));

      expect(api.search).toHaveBeenCalledWith(expect.objectContaining({ q: 'sam', division: null }));
    });
  });

  describe('when the url has a trust band', () => {
    it('passes it to the api', async () => {
      const api = apiReturning({ ok: true, value: athletePage() });

      await loadAthleteSearch(api, NO_RACES, new URLSearchParams('trustBand=good'));

      expect(api.search).toHaveBeenCalledWith(expect.objectContaining({ trustBand: 'good' }));
    });
  });

  describe('when the url asks for finish sort without a race', () => {
    it('drops the sort before calling the api', async () => {
      const api = apiReturning({ ok: true, value: athletePage() });

      await loadAthleteSearch(api, NO_RACES, new URLSearchParams('sort=finish'));

      expect(api.search).toHaveBeenCalledWith(expect.objectContaining({ sort: 'name', dir: 'asc', raceId: null }));
    });
  });

  describe('when the url asks for finish sort with a race', () => {
    it('sends it through', async () => {
      const api = apiReturning({ ok: true, value: athletePage() });

      await loadAthleteSearch(api, NO_RACES, new URLSearchParams('sort=finish&raceId=r1'));

      expect(api.search).toHaveBeenCalledWith(expect.objectContaining({ sort: 'finish', raceId: 'r1' }));
    });
  });

  describe.each([
    [429, 'rate_limited'],
    [400, 'invalid'],
    [502, 'unavailable'],
    [500, 'unavailable'],
  ])('when the api answers %i', (status, expected) => {
    it(`returns ${expected} without a page`, async () => {
      const data = await loadAthleteSearch(
        apiReturning({ ok: false, status, code: 'x' }),
        NO_RACES,
        new URLSearchParams(),
      );

      expect(data).toMatchObject({ status: expected, page: null });
    });
  });

  describe('when the request itself failed', () => {
    it('returns unavailable and does not throw', async () => {
      const api: AthleteSearchApi = {
        search: vi.fn().mockResolvedValue({ ok: false, status: 502, code: 'request_failed' }),
      };

      await expect(loadAthleteSearch(api, NO_RACES, new URLSearchParams())).resolves.toMatchObject({
        status: 'unavailable',
      });
    });
  });

  describe('when races load', () => {
    it('returns them with the page', async () => {
      const race = raceItem();
      const racesApi = racesReturning({ ok: true, value: { items: [race], nextCursor: null } });
      const data = await loadAthleteSearch(
        apiReturning({ ok: true, value: athletePage() }),
        racesApi,
        new URLSearchParams(),
      );

      expect(data.races).toEqual([race]);
    });
  });

  describe('when the race list has more pages', () => {
    it('follows the cursor', async () => {
      const racesApi = racesReturning(
        { ok: true, value: { items: [raceItem({ id: 'r1' })], nextCursor: 'c1' } },
        { ok: true, value: { items: [raceItem({ id: 'r2' })], nextCursor: null } },
      );
      const data = await loadAthleteSearch(
        apiReturning({ ok: true, value: athletePage() }),
        racesApi,
        new URLSearchParams(),
      );

      expect(data.races.map((race) => race.id)).toEqual(['r1', 'r2']);
      expect(racesApi.listRaces).toHaveBeenLastCalledWith('c1');
    });
  });

  describe('when the race list fails', () => {
    it('still returns results with no races', async () => {
      const racesApi = racesReturning({ ok: false, status: 502, code: 'request_failed' });
      const data = await loadAthleteSearch(
        apiReturning({ ok: true, value: athletePage() }),
        racesApi,
        new URLSearchParams(),
      );

      expect(data).toMatchObject({ status: 'ok', races: [] });
    });
  });

  describe('when the race list request throws', () => {
    it('still returns results with no races', async () => {
      const racesApi: RaceListApi = { listRaces: vi.fn().mockRejectedValue(new Error('boom')) };
      const data = await loadAthleteSearch(
        apiReturning({ ok: true, value: athletePage() }),
        racesApi,
        new URLSearchParams(),
      );

      expect(data).toMatchObject({ status: 'ok', races: [] });
    });
  });
});
