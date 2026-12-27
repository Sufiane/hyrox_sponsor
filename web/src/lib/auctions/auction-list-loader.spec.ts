import { listFixture } from './auction-fixtures.ts';
import { loadAuctionList } from './auction-list-loader.ts';
import type { PublicAuctionApi } from './public-auction-api.ts';

describe('loadAuctionList', () => {
  let list: ReturnType<typeof vi.fn<PublicAuctionApi['list']>>;

  beforeEach(() => {
    list = vi.fn<PublicAuctionApi['list']>();
  });

  describe('when the api succeeds', () => {
    it('returns the page and the parsed params', async () => {
      list.mockResolvedValue({ ok: true, value: listFixture() });

      const data = await loadAuctionList({ list }, new URLSearchParams('status=open&zone=NOSE'));

      expect(list).toHaveBeenCalledWith({ status: 'open' });
      expect(data).toEqual({ params: { status: 'open' }, status: 'ok', page: listFixture() });
    });
  });

  describe.each([
    [429, 'rate_limited'],
    [400, 'invalid'],
    [502, 'unavailable'],
    [500, 'unavailable'],
  ])('when the api answers %i', (httpStatus, expected) => {
    it(`reports ${expected}`, async () => {
      list.mockResolvedValue({ ok: false, status: httpStatus, code: 'x' });

      const data = await loadAuctionList({ list }, new URLSearchParams());

      expect(data.status).toBe(expected);
      expect(data.page).toBeNull();
    });
  });
});
