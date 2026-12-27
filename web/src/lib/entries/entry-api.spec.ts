import { createEntryApi } from './entry-api.ts';

const INPUT = {
  name: 'Hyrox Paris',
  location: 'Paris, France',
  date: '2027-03-14T08:00:00+01:00',
  timezone: 'Europe/Paris',
  division: 'SINGLE_OPEN_MEN',
};

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('entry api logRace', () => {
  describe('when the server returns 201', () => {
    it('returns the logged entry and posts the input', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ id: 'entry 1', extra: true }, 201));
      const api = createEntryApi('http://api', fetchImpl);

      const result = await api.logRace('ath/1', INPUT);

      expect(result).toEqual({ ok: true, value: { id: 'entry 1', extra: true } });
      expect(fetchImpl).toHaveBeenCalledWith(
        'http://api/athletes/ath%2F1/race-entries',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify(INPUT),
          headers: { 'Content-Type': 'application/json' },
        }),
      );
    });
  });

  describe('when the server returns 409', () => {
    it('returns the error code', async () => {
      const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ message: 'race_entry_date_conflict' }, 409));

      const result = await createEntryApi('http://api', fetchImpl).logRace('ath-1', INPUT);

      expect(result).toEqual({ ok: false, status: 409, code: 'race_entry_date_conflict' });
    });
  });

  describe('when the network fails', () => {
    it('returns a request failure', async () => {
      const fetchImpl = vi.fn().mockRejectedValue(new TypeError('offline'));

      const result = await createEntryApi('http://api', fetchImpl).logRace('ath-1', INPUT);

      expect(result).toEqual({ ok: false, status: 502, code: 'request_failed' });
    });
  });
});
