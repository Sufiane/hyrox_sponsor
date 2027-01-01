import type { Mock } from 'vitest';
import { createBidderApi } from './bidder-api.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('createBidderApi', () => {
  let fetchImpl: Mock<typeof fetch>;

  beforeEach(() => {
    fetchImpl = vi.fn<typeof fetch>();
  });

  describe('createSetupIntent', () => {
    describe('when no token is stored', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(
          jsonResponse(
            { clientSecret: 'seti_secret', bidderToken: 'a.b.c', bidderTokenExpiresAt: '2026-11-18T00:00:00.000Z' },
            201,
          ),
        );
      });

      it('posts the email without a token header', async () => {
        await createBidderApi('http://api.test', fetchImpl).createSetupIntent('guest@example.com', null);

        expect(fetchImpl).toHaveBeenCalledWith('http://api.test/bidders/setup-intents', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'guest@example.com' }),
        });
      });

      it('returns the response body', async () => {
        await expect(
          createBidderApi('http://api.test', fetchImpl).createSetupIntent('guest@example.com', null),
        ).resolves.toEqual({
          ok: true,
          value: {
            clientSecret: 'seti_secret',
            bidderToken: 'a.b.c',
            bidderTokenExpiresAt: '2026-11-18T00:00:00.000Z',
          },
        });
      });
    });

    describe('when a token is stored', () => {
      it('sends it in X-Bidder-Token', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({}, 201));

        await createBidderApi('http://api.test', fetchImpl).createSetupIntent('guest@example.com', 'a.b.c');

        expect(fetchImpl).toHaveBeenCalledWith(
          'http://api.test/bidders/setup-intents',
          expect.objectContaining({ headers: { 'content-type': 'application/json', 'x-bidder-token': 'a.b.c' } }),
        );
      });
    });

    describe('when the API rejects the token', () => {
      it('returns the error code and status', async () => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'bidder_token_required' }, 401));

        await expect(
          createBidderApi('http://api.test', fetchImpl).createSetupIntent('guest@example.com', null),
        ).resolves.toEqual({ ok: false, status: 401, code: 'bidder_token_required' });
      });
    });
  });

  describe('reissueToken', () => {
    beforeEach(() => {
      fetchImpl.mockResolvedValue(
        jsonResponse({ bidderToken: 'n.e.w', bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z' }, 201),
      );
    });

    describe('when a token is stored', () => {
      it('posts the client secret with the token header', async () => {
        await createBidderApi('http://api.test', fetchImpl).reissueToken('seti_1_secret_x', 'o.l.d');

        expect(fetchImpl).toHaveBeenCalledWith('http://api.test/bidders/tokens', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-bidder-token': 'o.l.d' },
          body: JSON.stringify({ setupIntentClientSecret: 'seti_1_secret_x' }),
        });
      });

      it('returns the new token', async () => {
        await expect(
          createBidderApi('http://api.test', fetchImpl).reissueToken('seti_1_secret_x', 'o.l.d'),
        ).resolves.toEqual({
          ok: true,
          value: { bidderToken: 'n.e.w', bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z' },
        });
      });
    });

    describe('when no token is stored', () => {
      it('omits the token header', async () => {
        await createBidderApi('http://api.test', fetchImpl).reissueToken('seti_1_secret_x', null);

        expect(fetchImpl.mock.calls[0][1]).toEqual(
          expect.objectContaining({ headers: { 'content-type': 'application/json' } }),
        );
      });
    });

    describe('when the server rejects', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'bidder_token_required' }, 401));
      });

      it('returns the error code', async () => {
        await expect(
          createBidderApi('http://api.test', fetchImpl).reissueToken('seti_1_secret_x', 'o.l.d'),
        ).resolves.toEqual({ ok: false, status: 401, code: 'bidder_token_required' });
      });
    });
  });

  describe('requestRecovery', () => {
    describe('when the server accepts', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(jsonResponse({ status: 'recovery_pending' }, 202));
      });

      it('posts the email without a token header', async () => {
        await createBidderApi('http://api.test', fetchImpl).requestRecovery('guest@example.com');

        expect(fetchImpl).toHaveBeenCalledWith('http://api.test/bidders/recovery-requests', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'guest@example.com' }),
        });
      });

      it('returns the parsed body', async () => {
        await expect(
          createBidderApi('http://api.test', fetchImpl).requestRecovery('guest@example.com'),
        ).resolves.toEqual({ ok: true, value: { status: 'recovery_pending' } });
      });
    });

    describe('when the server throttles', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'ThrottlerException: Too Many Requests' }, 429));
      });

      it('returns the status', async () => {
        await expect(
          createBidderApi('http://api.test', fetchImpl).requestRecovery('guest@example.com'),
        ).resolves.toMatchObject({ ok: false, status: 429 });
      });
    });
  });

  describe('redeemRecovery', () => {
    describe('when the server accepts', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(
          jsonResponse({ bidderToken: 'n.e.w', bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z' }, 201),
        );
      });

      it('posts the token without a bidder header', async () => {
        await createBidderApi('http://api.test', fetchImpl).redeemRecovery('raw-token');

        expect(fetchImpl).toHaveBeenCalledWith('http://api.test/bidders/recovery-redemptions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ token: 'raw-token' }),
        });
      });

      it('returns the parsed body', async () => {
        await expect(createBidderApi('http://api.test', fetchImpl).redeemRecovery('raw-token')).resolves.toEqual({
          ok: true,
          value: { bidderToken: 'n.e.w', bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z' },
        });
      });
    });

    describe('when the link is invalid', () => {
      beforeEach(() => {
        fetchImpl.mockResolvedValue(jsonResponse({ message: 'bidder_recovery_link_invalid' }, 401));
      });

      it('returns the error code', async () => {
        await expect(createBidderApi('http://api.test', fetchImpl).redeemRecovery('raw-token')).resolves.toEqual({
          ok: false,
          status: 401,
          code: 'bidder_recovery_link_invalid',
        });
      });
    });
  });

  describe('exportData', () => {
    it('gets the export with the bidder token header', async () => {
      fetchImpl.mockResolvedValue(new Response('{}'));

      await createBidderApi('http://api.test', fetchImpl).exportData('a.b.c');

      expect(fetchImpl).toHaveBeenCalledWith('http://api.test/bidders/me/export', {
        method: 'GET',
        headers: { 'content-type': 'application/json', 'x-bidder-token': 'a.b.c' },
      });
    });
  });
});
