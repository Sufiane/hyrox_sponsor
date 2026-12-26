import type { ResultsApi } from './results-api.ts';
import { loadHomeRaces } from './home-races-loader.ts';
import type { PublicRaceListItem } from './results-types.ts';

const NOW = new Date('2026-12-26T12:00:00.000Z').getTime();

function race(id: string, date: string): PublicRaceListItem {
  return { id, name: `Race ${id}`, location: 'Somewhere', date, timezone: 'UTC', resultCount: 0, verifiedCount: 0 };
}

function apiReturning(listRaces: ResultsApi['listRaces']): ResultsApi {
  return { listRaces, getRace: vi.fn(), listResults: vi.fn() };
}

describe('loadHomeRaces', () => {
  describe('when there are upcoming and past races', () => {
    it('returns only upcoming races, soonest first', async () => {
      const api = apiReturning(
        vi.fn().mockResolvedValue({
          ok: true,
          value: {
            items: [
              race('past', '2026-10-01T00:00:00.000Z'),
              race('later', '2027-05-01T00:00:00.000Z'),
              race('soon', '2027-01-15T00:00:00.000Z'),
            ],
            nextCursor: null,
          },
        }),
      );

      const data = await loadHomeRaces(api, NOW);

      expect(data.upcomingRaces.map((entry) => entry.id)).toEqual(['soon', 'later']);
    });
  });

  describe('when a race is later today but already started', () => {
    it('still lists it as upcoming', async () => {
      const api = apiReturning(
        vi.fn().mockResolvedValue({
          ok: true,
          value: {
            items: [race('today', '2026-12-26T08:00:00.000Z'), race('yesterday', '2026-12-25T23:00:00.000Z')],
            nextCursor: null,
          },
        }),
      );

      const data = await loadHomeRaces(api, NOW);

      expect(data.upcomingRaces.map((entry) => entry.id)).toEqual(['today']);
    });
  });

  describe('when there are more than three upcoming races', () => {
    it('returns three', async () => {
      const items = ['a', 'b', 'c', 'd'].map((id, index) => race(id, `2027-0${index + 1}-01T00:00:00.000Z`));
      const api = apiReturning(vi.fn().mockResolvedValue({ ok: true, value: { items, nextCursor: null } }));

      expect((await loadHomeRaces(api, NOW)).upcomingRaces).toHaveLength(3);
    });
  });

  describe('when the api answers with an error', () => {
    it('returns no races instead of throwing', async () => {
      const api = apiReturning(vi.fn().mockResolvedValue({ ok: false, status: 502, code: 'request_failed' }));

      expect(await loadHomeRaces(api, NOW)).toEqual({ upcomingRaces: [] });
    });
  });

  describe('when the api call rejects', () => {
    it('returns no races instead of throwing', async () => {
      const api = apiReturning(vi.fn().mockRejectedValue(new Error('network')));

      expect(await loadHomeRaces(api, NOW)).toEqual({ upcomingRaces: [] });
    });
  });
});
