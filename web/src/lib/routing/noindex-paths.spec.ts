import { NOINDEX_PREFIXES, isNoindexPath } from './noindex-paths.ts';

describe('isNoindexPath', () => {
  describe('when the path is a private prefix or under one', () => {
    it.each(NOINDEX_PREFIXES.flatMap((prefix) => [prefix, `${prefix}/x/y`]))('flags %s', (pathname) => {
      expect(isNoindexPath(pathname)).toBe(true);
    });

    it('ignores case', () => {
      expect(isNoindexPath('/Account/Profile')).toBe(true);
    });
  });

  describe('when the path is public', () => {
    it.each(['/', '/athletes', '/auctions/a1', '/results', '/results/r1', '/accounting', '/login-help'])(
      'leaves %s indexable',
      (pathname) => {
        expect(isNoindexPath(pathname)).toBe(false);
      },
    );
  });
});
