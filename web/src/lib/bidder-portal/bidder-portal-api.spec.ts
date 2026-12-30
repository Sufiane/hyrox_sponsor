import { createBidderPortalApi } from './bidder-portal-api.ts';
import { bidListFixture } from './portal-fixtures.ts';

describe('createBidderPortalApi', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
  });

  describe('when there is no token', () => {
    it('short-circuits list without fetching', async () => {
      const result = await createBidderPortalApi('http://api', fetchMock).listBids(null);

      expect(result).toEqual({ ok: false, status: 401, code: 'bidder_token_required' });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('short-circuits detail without fetching', async () => {
      const result = await createBidderPortalApi('http://api', fetchMock).getAuction('auc_1', null);

      expect(result).toMatchObject({ ok: false, status: 401 });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('when listing bids with a token', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify(bidListFixture()), { status: 200 }));
    });

    it('sends the token header and returns the body', async () => {
      const result = await createBidderPortalApi('http://api', fetchMock).listBids('a.b.c');

      expect(fetchMock).toHaveBeenCalledWith('http://api/bidders/me/bids', { headers: { 'x-bidder-token': 'a.b.c' } });
      expect(result).toEqual({ ok: true, value: bidListFixture() });
    });
  });

  describe('when the server rejects the request', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'auction_not_found' }), { status: 404 }));
    });

    it('parses the error code', async () => {
      const result = await createBidderPortalApi('http://api', fetchMock).getAuction('auc/1', 'a.b.c');

      expect(fetchMock.mock.calls[0]?.[0]).toBe('http://api/bidders/me/auctions/auc%2F1');
      expect(result).toEqual({ ok: false, status: 404, code: 'auction_not_found' });
    });
  });

  describe('when the network fails', () => {
    it('returns request_failed', async () => {
      fetchMock.mockRejectedValue(new TypeError('offline'));

      const result = await createBidderPortalApi('http://api', fetchMock).listBids('a.b.c');

      expect(result).toMatchObject({ ok: false, code: 'request_failed' });
    });
  });
});
