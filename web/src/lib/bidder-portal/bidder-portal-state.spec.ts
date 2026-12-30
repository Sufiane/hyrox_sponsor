import type { BidderTokenStore } from '../bidder/bidder-token-store.ts';
import type { ApiResult } from '../results/api-result.ts';
import { loadPortalState } from './bidder-portal-state.ts';

describe('loadPortalState', () => {
  let token: string | null;
  let tokenStore: BidderTokenStore;
  let fetcher: ReturnType<typeof vi.fn<(token: string | null) => Promise<ApiResult<string>>>>;

  beforeEach(() => {
    token = 'a.b.c';
    tokenStore = { get: vi.fn(() => token), set: vi.fn(), clear: vi.fn() };
    fetcher = vi.fn<(token: string | null) => Promise<ApiResult<string>>>().mockResolvedValue({ ok: true, value: 'x' });
  });

  describe('when no token is stored', () => {
    it('is signed out without fetching', async () => {
      token = null;

      expect(await loadPortalState(tokenStore, fetcher)).toEqual({ kind: 'signed_out', expired: false });
      expect(fetcher).not.toHaveBeenCalled();
    });
  });

  describe('when the fetch succeeds', () => {
    it('is ready', async () => {
      expect(await loadPortalState(tokenStore, fetcher)).toEqual({ kind: 'ready', value: 'x' });
      expect(fetcher).toHaveBeenCalledWith('a.b.c');
    });
  });

  describe('when the server answers 401', () => {
    it('clears the token and is signed out as expired', async () => {
      fetcher.mockResolvedValue({ ok: false, status: 401, code: 'bidder_token_required' });

      expect(await loadPortalState(tokenStore, fetcher)).toEqual({ kind: 'signed_out', expired: true });
      expect(tokenStore.clear).toHaveBeenCalled();
    });
  });

  describe('when the server answers 404', () => {
    it('is not found', async () => {
      fetcher.mockResolvedValue({ ok: false, status: 404, code: 'auction_not_found' });

      expect(await loadPortalState(tokenStore, fetcher)).toEqual({ kind: 'not_found' });
    });
  });

  describe('when the server answers 429', () => {
    it('is an error with throttle copy', async () => {
      fetcher.mockResolvedValue({ ok: false, status: 429, code: 'ThrottlerException' });

      expect(await loadPortalState(tokenStore, fetcher)).toEqual({
        kind: 'error',
        message: 'Too many requests. Wait a minute and try again.',
      });
      expect(tokenStore.clear).not.toHaveBeenCalled();
    });
  });
});
