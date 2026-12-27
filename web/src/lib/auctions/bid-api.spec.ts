import type { Mock } from 'vitest';
import { createBidApi } from './bid-api.ts';
import type { PlaceBidResponse } from './bid-api.ts';

const RESPONSE: PlaceBidResponse = {
  bidId: 'bid_1',
  auctionId: 'auc_1',
  amountCents: 13_000,
  status: 'LEADING',
  placedAt: '2999-01-01T12:00:00.000Z',
  closeAt: '2999-01-02T12:00:00.000Z',
  minimumNextBidCents: 13_650,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('createBidApi', () => {
  let fetchImpl: Mock<typeof fetch>;

  function requestInit(): RequestInit {
    return fetchImpl.mock.calls[0]?.[1] ?? {};
  }

  beforeEach(() => {
    fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(RESPONSE, 201));
  });

  describe('when placing a bid without consent', () => {
    it('posts the amount with the bidder token and omits the tos version', async () => {
      const result = await createBidApi('http://api.test', fetchImpl).placeBid({
        auctionId: 'a/1',
        amountCents: 13_000,
        token: 'tok.en',
        fallbackTosVersion: null,
      });

      expect(String(fetchImpl.mock.calls[0]?.[0])).toBe('http://api.test/auctions/a%2F1/bids');
      expect(requestInit().method).toBe('POST');
      expect(requestInit().headers).toMatchObject({ 'x-bidder-token': 'tok.en' });
      expect(JSON.parse(String(requestInit().body))).toEqual({ amountCents: 13_000 });
      expect(result).toEqual({ ok: true, value: RESPONSE });
    });
  });

  describe('when placing a bid with consent', () => {
    it('sends the tos version', async () => {
      await createBidApi('http://api.test', fetchImpl).placeBid({
        auctionId: 'a1',
        amountCents: 13_000,
        token: 't',
        fallbackTosVersion: '2026-12-03-draft',
      });

      expect(JSON.parse(String(requestInit().body))).toEqual({
        amountCents: 13_000,
        fallbackTosVersion: '2026-12-03-draft',
      });
    });
  });

  describe('when the api rejects the bid', () => {
    it('returns the error code and status', async () => {
      fetchImpl.mockResolvedValue(jsonResponse({ message: 'card_declined' }, 402));

      await expect(
        createBidApi('http://api.test', fetchImpl).placeBid({
          auctionId: 'a1',
          amountCents: 1,
          token: 't',
          fallbackTosVersion: null,
        }),
      ).resolves.toEqual({ ok: false, status: 402, code: 'card_declined' });
    });
  });

  describe('when the success body is malformed', () => {
    it('returns request_failed', async () => {
      fetchImpl.mockResolvedValue(jsonResponse({ bidId: 'x' }, 201));

      await expect(
        createBidApi('http://api.test', fetchImpl).placeBid({
          auctionId: 'a1',
          amountCents: 1,
          token: 't',
          fallbackTosVersion: null,
        }),
      ).resolves.toMatchObject({ ok: false, code: 'request_failed' });
    });
  });
});
