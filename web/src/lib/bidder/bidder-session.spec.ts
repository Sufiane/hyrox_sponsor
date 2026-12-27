import { createBrowserBidderSession } from './bidder-session.ts';

describe('createBrowserBidderSession', () => {
  beforeEach(() => {
    sessionStorage.clear();
  });

  describe('when sessionStorage is available', () => {
    it('exposes the storage and the api base url', () => {
      const session = createBrowserBidderSession();

      expect(session.storage).toBe(sessionStorage);
      expect(session.baseUrl).toMatch(/^https?:\/\//);
    });

    it('persists the bidder token in sessionStorage', () => {
      const session = createBrowserBidderSession();

      session.tokenStore.set('a.b.c', '2999-01-01T00:00:00.000Z');

      expect(createBrowserBidderSession().tokenStore.get()).toBe('a.b.c');
      expect(sessionStorage.getItem('bidder-token')).not.toBeNull();
    });
  });

  describe('when sessionStorage is undefined', () => {
    it('has no storage and keeps the token in memory', () => {
      vi.stubGlobal('sessionStorage', undefined);

      const session = createBrowserBidderSession();

      session.tokenStore.set('a.b.c', '2999-01-01T00:00:00.000Z');

      expect(session.storage).toBeNull();
      expect(session.tokenStore.get()).toBe('a.b.c');

      vi.unstubAllGlobals();
    });
  });
});
