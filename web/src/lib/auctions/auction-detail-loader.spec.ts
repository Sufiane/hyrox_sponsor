import { detailFixture } from './auction-fixtures.ts';
import { loadAuctionDetail } from './auction-detail-loader.ts';
import type { PublicAuctionApi } from './public-auction-api.ts';

describe('loadAuctionDetail', () => {
  let get: ReturnType<typeof vi.fn<PublicAuctionApi['get']>>;

  beforeEach(() => {
    get = vi.fn<PublicAuctionApi['get']>();
  });

  describe('when the api succeeds', () => {
    it('returns the detail', async () => {
      get.mockResolvedValue({ ok: true, value: detailFixture() });

      await expect(loadAuctionDetail({ get }, 'auc_1')).resolves.toEqual(detailFixture());
      expect(get).toHaveBeenCalledWith('auc_1');
    });
  });

  describe.each([404, 400])('when the api answers %i', (status) => {
    it('throws a 404', async () => {
      get.mockResolvedValue({ ok: false, status, code: 'auction_not_found' });

      await expect(loadAuctionDetail({ get }, 'x')).rejects.toMatchObject({ status: 404 });
    });
  });

  describe.each([429, 500, 502])('when the api answers %i', (status) => {
    it('throws a 502', async () => {
      get.mockResolvedValue({ ok: false, status, code: 'x' });

      await expect(loadAuctionDetail({ get }, 'x')).rejects.toMatchObject({ status: 502 });
    });
  });
});
