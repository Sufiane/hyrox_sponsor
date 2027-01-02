import type { Mock } from 'vitest';
import { createStaffRaceApi } from './staff-race-api.ts';
import type { StaffRaceInput } from './staff-race-types.ts';

const INPUT: StaffRaceInput = {
  name: 'Hyrox London',
  date: '2026-12-01T09:00:00.000Z',
  timezone: 'Europe/London',
  location: 'London',
  venue: 'Excel',
  country: 'GB',
  divisions: ['SINGLE_OPEN_MEN'],
  resultSource: 'MANUAL_PROOF',
};

describe('createStaffRaceApi', () => {
  let authedFetch: Mock<typeof fetch>;

  function api(): ReturnType<typeof createStaffRaceApi> {
    return createStaffRaceApi('http://api.test', authedFetch);
  }

  beforeEach(() => {
    authedFetch = vi.fn<typeof fetch>();
  });

  describe('list', () => {
    it.each([true, false])('gets the catalogue with includeArchived=%s', async (includeArchived) => {
      authedFetch.mockResolvedValue(new Response(JSON.stringify([])));

      const result = await api().list(includeArchived);

      expect(authedFetch).toHaveBeenCalledWith(`http://api.test/staff/races?includeArchived=${includeArchived}`, {
        method: 'GET',
      });
      expect(result).toEqual({ ok: true, value: [] });
    });
  });

  describe('create', () => {
    it('posts the race', async () => {
      authedFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'r1' })));

      const result = await api().create(INPUT);

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/races', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(INPUT),
      });
      expect(result).toEqual({ ok: true, value: { id: 'r1' } });
    });

    describe('when the server answers with an error code', () => {
      it('returns the code and status', async () => {
        authedFetch.mockResolvedValue(new Response(JSON.stringify({ message: 'race_duplicate' }), { status: 409 }));

        expect(await api().create(INPUT)).toEqual({ ok: false, status: 409, code: 'race_duplicate' });
      });
    });
  });

  describe('update', () => {
    it('patches only the given fields with the id encoded', async () => {
      authedFetch.mockResolvedValue(new Response(JSON.stringify({ id: 'r/1' })));

      await api().update('r/1', { venue: 'Olympia' });

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/races/r%2F1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ venue: 'Olympia' }),
      });
    });
  });

  describe.each(['archive', 'unarchive'] as const)('%s', (action) => {
    it('posts to the action path', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await api()[action]('r1');

      expect(authedFetch).toHaveBeenCalledWith(`http://api.test/staff/races/r1/${action}`, { method: 'POST' });
      expect(result).toEqual({ ok: true, value: undefined });
    });
  });
});
