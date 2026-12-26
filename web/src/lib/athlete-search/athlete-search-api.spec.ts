import type { Mock } from 'vitest';
import { createAthleteSearchApi } from './athlete-search-api.ts';
import { DEFAULT_PARAMS, athleteItem, athletePage } from './test-fixtures.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createAthleteSearchApi', () => {
  let fetchImpl: Mock<typeof fetch>;

  function api(clientIp?: string | null): ReturnType<typeof createAthleteSearchApi> {
    return createAthleteSearchApi({ baseUrl: 'http://api.test', fetchImpl, clientIp });
  }

  function requestedUrl(): string {
    return String(fetchImpl.mock.calls[0]?.[0]);
  }

  function requestedHeaders(): Record<string, string> {
    return (fetchImpl.mock.calls[0]?.[1]?.headers ?? {}) as Record<string, string>;
  }

  beforeEach(() => {
    fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(athletePage()));
  });

  describe('when every param is set', () => {
    it('sends all of them', async () => {
      await api().search({
        q: 'sam',
        raceId: 'race_1',
        division: 'SINGLE_OPEN_MEN',
        hasOpenAuctions: true,
        gender: 'women',
        raceWithinDays: 30,
        trustBand: 'good',
        country: 'ES',
        sort: 'sponsored',
        dir: 'asc',
        cursor: 'abc',
      });

      const url = new URL(requestedUrl());

      expect(url.origin + url.pathname).toBe('http://api.test/public/athletes');
      expect(Object.fromEntries(url.searchParams)).toEqual({
        q: 'sam',
        raceId: 'race_1',
        division: 'SINGLE_OPEN_MEN',
        hasOpenAuctions: 'true',
        gender: 'women',
        raceWithinDays: '30',
        trustBand: 'good',
        country: 'ES',
        sort: 'sponsored',
        dir: 'asc',
        cursor: 'abc',
      });
    });
  });

  describe('when params are empty or default', () => {
    it('omits them all', async () => {
      await api().search(DEFAULT_PARAMS);

      expect(requestedUrl()).toBe('http://api.test/public/athletes');
    });
  });

  describe('when the dir is the default for the sort', () => {
    it('omits dir', async () => {
      await api().search({ ...DEFAULT_PARAMS, sort: 'sponsored', dir: 'desc' });

      expect(new URL(requestedUrl()).searchParams.has('dir')).toBe(false);
    });
  });

  describe('when q has special characters', () => {
    it('encodes them', async () => {
      await api().search({ ...DEFAULT_PARAMS, q: "o'neil & co" });

      expect(new URL(requestedUrl()).searchParams.get('q')).toBe("o'neil & co");
    });
  });

  describe('when a client ip is given', () => {
    it('forwards it in X-Forwarded-For', async () => {
      await api('203.0.113.9').search(DEFAULT_PARAMS);

      expect(requestedHeaders()['X-Forwarded-For']).toBe('203.0.113.9');
    });
  });

  describe('when the client ip is null', () => {
    it('sends no X-Forwarded-For', async () => {
      await api(null).search(DEFAULT_PARAMS);

      expect(requestedHeaders()).not.toHaveProperty('X-Forwarded-For');
    });
  });

  describe('when the response is valid', () => {
    it('returns the page', async () => {
      const result = await api().search(DEFAULT_PARAMS);

      expect(result).toEqual({ ok: true, value: athletePage() });
    });
  });

  describe('when the body shape is invalid', () => {
    it.each([
      ['items missing', { nextCursor: null }],
      ['band unknown', { items: [{ ...athletePage().items[0], trust: { score: 1, band: 'meh' } }], nextCursor: null }],
      ['id not a string', { items: [{ ...athletePage().items[0], id: 7 }], nextCursor: null }],
      ['country is a number', { items: [{ ...athletePage().items[0], country: 5 }], nextCursor: null }],
      ['country is missing', { items: [{ ...athletePage().items[0], country: undefined }], nextCursor: null }],
      ['nextCursor missing', { items: [] }],
    ])('returns request_failed when %s', async (_label, body) => {
      fetchImpl.mockResolvedValue(jsonResponse(body));

      expect(await api().search(DEFAULT_PARAMS)).toMatchObject({ ok: false, code: 'request_failed' });
    });
  });

  describe('when an item has a country', () => {
    it('returns the page', async () => {
      const page = athletePage({ items: [athleteItem({ country: 'ES' })] });

      fetchImpl.mockResolvedValue(jsonResponse(page));

      expect(await api().search(DEFAULT_PARAMS)).toEqual({ ok: true, value: page });
    });
  });

  describe('when the api answers a non-ok status', () => {
    it('passes the status through', async () => {
      fetchImpl.mockResolvedValue(jsonResponse({ message: 'throttled' }, 429));

      expect(await api().search(DEFAULT_PARAMS)).toMatchObject({ ok: false, status: 429 });
    });
  });
});
