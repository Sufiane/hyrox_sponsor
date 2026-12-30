import { createDisputeApi } from './dispute-api.ts';

describe('createDisputeApi', () => {
  let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

  beforeEach(() => {
    fetchMock = vi.fn<typeof fetch>();
  });

  describe('when there is no token', () => {
    it('does not fetch', async () => {
      const result = await createDisputeApi('http://api', fetchMock).raiseDispute('auc_1', 'bad', null);

      expect(result).toMatchObject({ ok: false, status: 401 });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('when raising with a token', () => {
    beforeEach(() => {
      fetchMock.mockResolvedValue(
        new Response(JSON.stringify({ disputeId: 'd1', auctionId: 'auc_1', status: 'OPEN' }), { status: 201 }),
      );
    });

    it('posts the trimmed reason with the token', async () => {
      const result = await createDisputeApi('http://api', fetchMock).raiseDispute('auc_1', '  wrong photo  ', 'a.b.c');

      expect(fetchMock).toHaveBeenCalledWith('http://api/auctions/auc_1/disputes', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-bidder-token': 'a.b.c' },
        body: JSON.stringify({ reason: 'wrong photo' }),
      });
      expect(result).toEqual({ ok: true, value: { disputeId: 'd1', auctionId: 'auc_1', status: 'OPEN' } });
    });
  });
});
