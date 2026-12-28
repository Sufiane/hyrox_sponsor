import type { Mock } from 'vitest';
import { createStaffResultApi } from './staff-result-api.ts';

describe('createStaffResultApi', () => {
  let authedFetch: Mock<typeof fetch>;

  function api(): ReturnType<typeof createStaffResultApi> {
    return createStaffResultApi('http://api.test', authedFetch);
  }

  beforeEach(() => {
    authedFetch = vi.fn<typeof fetch>();
  });

  describe('listAwaitingReview', () => {
    it('gets the pending results', async () => {
      const payload = { items: [], pendingTotal: 0 };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(payload)));

      const result = await api().listAwaitingReview();

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-results', { method: 'GET' });
      expect(result).toEqual({ ok: true, value: payload });
    });
  });

  describe('getDetail', () => {
    it('gets the detail with the id encoded', async () => {
      const payload = { raceResultId: 'r/1' };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(payload)));

      const result = await api().getDetail('r/1');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-results/r%2F1', { method: 'GET' });
      expect(result).toEqual({ ok: true, value: payload });
    });
  });

  describe('approve', () => {
    it('posts the submittedAt stamp', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await api().approve('r1', '2026-12-05T09:00:00.000Z');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-results/r1/approve', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ submittedAt: '2026-12-05T09:00:00.000Z' }),
      });
      expect(result).toEqual({ ok: true, value: undefined });
    });
  });

  describe('reject', () => {
    it('posts the submittedAt stamp and reason', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      await api().reject('r1', '2026-12-05T09:00:00.000Z', 'Photo unreadable');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/race-results/r1/reject', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ submittedAt: '2026-12-05T09:00:00.000Z', reason: 'Photo unreadable' }),
      });
    });

    describe('when the result changed', () => {
      it('returns the code and status', async () => {
        authedFetch.mockResolvedValue(new Response(JSON.stringify({ message: 'result_changed' }), { status: 409 }));

        expect(await api().reject('r1', 'x', 'y')).toEqual({ ok: false, status: 409, code: 'result_changed' });
      });
    });
  });
});
