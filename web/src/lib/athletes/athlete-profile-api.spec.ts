import type { Mock } from 'vitest';
import { createAthleteProfileApi } from './athlete-profile-api.ts';
import { fixtureZones } from './profile-fixtures.ts';

const PROFILE = {
  displayName: 'Sam K.',
  country: 'ES',
  trust: { score: 65, band: 'good' },
  lifetimeSponsorshipCents: 1_250_000,
  entriesTruncated: false,
  entries: [
    {
      raceId: 'r1',
      raceName: 'Hyrox Chicago',
      location: 'Chicago',
      date: '2026-09-01T10:00:00.000Z',
      timezone: 'America/Chicago',
      division: 'SINGLE_OPEN_MEN',
      result: { finishTimeSeconds: 4321, verified: true },
      zones: null,
    },
    {
      raceId: 'r2',
      raceName: 'Hyrox Berlin',
      location: 'Berlin',
      date: '2027-01-01T10:00:00.000Z',
      timezone: 'Europe/Berlin',
      division: 'SINGLE_OPEN_MEN',
      result: null,
      zones: fixtureZones({ LEFT_PEC: 'sponsored', ASS: 'held' }),
    },
  ],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createAthleteProfileApi', () => {
  let fetchImpl: Mock<typeof fetch>;

  function api(): ReturnType<typeof createAthleteProfileApi> {
    return createAthleteProfileApi({ baseUrl: 'http://api.test', fetchImpl });
  }

  beforeEach(() => {
    fetchImpl = vi.fn<typeof fetch>();
  });

  describe('when the body is valid', () => {
    it('returns the profile', async () => {
      fetchImpl.mockResolvedValue(jsonResponse(PROFILE));

      expect(await api().getProfile('a1')).toEqual({ ok: true, value: PROFILE });
    });

    it('encodes the athlete id', async () => {
      fetchImpl.mockResolvedValue(jsonResponse(PROFILE));

      await api().getProfile('a b/c');

      expect(fetchImpl).toHaveBeenCalledWith('http://api.test/public/athletes/a%20b%2Fc', { method: 'GET' });
    });
  });

  describe('when the country is null', () => {
    it('returns the profile', async () => {
      fetchImpl.mockResolvedValue(jsonResponse({ ...PROFILE, country: null }));

      expect(await api().getProfile('a1')).toEqual({ ok: true, value: { ...PROFILE, country: null } });
    });
  });

  describe('when the api returns 404', () => {
    it('returns a not-ok result with status 404', async () => {
      fetchImpl.mockResolvedValue(jsonResponse({ message: 'athlete_not_found' }, 404));

      expect(await api().getProfile('a1')).toMatchObject({ ok: false, status: 404 });
    });
  });

  describe('when the body is malformed', () => {
    it.each([
      ['country is a number', { ...PROFILE, country: 5 }],
      ['country is missing', { ...PROFILE, country: undefined }],
      ['trust is missing', { ...PROFILE, trust: undefined }],
      ['trust band is unknown', { ...PROFILE, trust: { score: 1, band: 'legend' } }],
      ['entries is not an array', { ...PROFILE, entries: 'nope' }],
      ['an entry lacks a race name', { ...PROFILE, entries: [{ ...PROFILE.entries[0], raceName: undefined }] }],
      ['zones key is missing', { ...PROFILE, entries: [{ ...PROFILE.entries[1], zones: undefined }] }],
      ['zones has eight items', { ...PROFILE, entries: [{ ...PROFILE.entries[1], zones: fixtureZones().slice(1) }] }],
      [
        'zones has ten items',
        { ...PROFILE, entries: [{ ...PROFILE.entries[1], zones: [...fixtureZones(), fixtureZones()[0]] }] },
      ],
      [
        'zones repeats a zone',
        { ...PROFILE, entries: [{ ...PROFILE.entries[1], zones: [...fixtureZones().slice(1), fixtureZones()[1]] }] },
      ],
      [
        'a zone is unknown',
        {
          ...PROFILE,
          entries: [
            { ...PROFILE.entries[1], zones: [...fixtureZones().slice(1), { zone: 'NECK', state: 'available' }] },
          ],
        },
      ],
      [
        'a zone state is unknown',
        {
          ...PROFILE,
          entries: [
            { ...PROFILE.entries[1], zones: [...fixtureZones().slice(1), { zone: 'LEFT_PEC', state: 'sold' }] },
          ],
        },
      ],
      [
        'a zone auctionId is a number',
        {
          ...PROFILE,
          entries: [
            {
              ...PROFILE.entries[1],
              zones: [...fixtureZones().slice(1), { zone: 'LEFT_PEC', state: 'held', auctionId: 5 }],
            },
          ],
        },
      ],
      [
        'a zone auctionId is missing',
        {
          ...PROFILE,
          entries: [
            { ...PROFILE.entries[1], zones: [...fixtureZones().slice(1), { zone: 'LEFT_PEC', state: 'held' }] },
          ],
        },
      ],
      ['a result is malformed', { ...PROFILE, entries: [{ ...PROFILE.entries[0], result: { verified: true } }] }],
    ])('rejects it when %s', async (_name, body) => {
      fetchImpl.mockResolvedValue(jsonResponse(body));

      expect(await api().getProfile('a1')).toMatchObject({ ok: false, status: 502 });
    });
  });
});
