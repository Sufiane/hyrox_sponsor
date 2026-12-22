import type { Mock } from 'vitest';
import { NotAuthenticatedError } from '../auth/auth-types.ts';
import { createStaffBlockedPayoutApi } from './staff-blocked-payout-api.ts';

describe('createStaffBlockedPayoutApi', () => {
  let authedFetch: Mock<typeof fetch>;

  function api(): ReturnType<typeof createStaffBlockedPayoutApi> {
    return createStaffBlockedPayoutApi('http://api.test', authedFetch);
  }

  beforeEach(() => {
    authedFetch = vi.fn<typeof fetch>();
  });

  describe('listBlocked', () => {
    it('gets the blocked payouts', async () => {
      const payload = { items: [], total: 0 };

      authedFetch.mockResolvedValue(new Response(JSON.stringify(payload)));

      const result = await api().listBlocked();

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/blocked-payouts', { method: 'GET' });
      expect(result).toEqual({ ok: true, value: payload });
    });

    describe('when the server fails without a message', () => {
      it('falls back to request_failed', async () => {
        authedFetch.mockResolvedValue(new Response(JSON.stringify({ statusCode: 500 }), { status: 500 }));

        expect(await api().listBlocked()).toEqual({ ok: false, status: 500, code: 'request_failed' });
      });
    });
  });

  describe('nudge', () => {
    it('posts to the encoded race entry and resolves ok on 204', async () => {
      authedFetch.mockResolvedValue(new Response(null, { status: 204 }));

      const result = await api().nudge('e/1');

      expect(authedFetch).toHaveBeenCalledWith('http://api.test/staff/blocked-payouts/e%2F1/nudge', {
        method: 'POST',
      });
      expect(result).toEqual({ ok: true, value: undefined });
    });

    describe('when the server rejects with a code', () => {
      it('returns the code and status', async () => {
        authedFetch.mockResolvedValue(
          new Response(JSON.stringify({ statusCode: 409, message: 'nudge_too_soon', error: 'Conflict' }), {
            status: 409,
          }),
        );

        expect(await api().nudge('e1')).toEqual({ ok: false, status: 409, code: 'nudge_too_soon' });
      });
    });

    describe('when the success status is not 204', () => {
      it('maps to request_failed', async () => {
        authedFetch.mockResolvedValue(new Response('{}', { status: 200 }));

        expect(await api().nudge('e1')).toEqual({ ok: false, status: 502, code: 'request_failed' });
      });
    });
  });

  describe('when the session is gone', () => {
    it('maps to not_authenticated', async () => {
      authedFetch.mockRejectedValue(new NotAuthenticatedError());

      expect(await api().listBlocked()).toEqual({ ok: false, status: 401, code: 'not_authenticated' });
      expect(await api().nudge('e1')).toEqual({ ok: false, status: 401, code: 'not_authenticated' });
    });
  });

  describe('when the request fails to send', () => {
    it('maps to request_failed', async () => {
      authedFetch.mockRejectedValue(new TypeError('network'));

      expect(await api().listBlocked()).toEqual({ ok: false, status: 502, code: 'request_failed' });
      expect(await api().nudge('e1')).toEqual({ ok: false, status: 502, code: 'request_failed' });
    });
  });
});
