import { isBlockedDevPath } from './dev-route-guard.ts';

describe('isBlockedDevPath', () => {
  describe('when running in production', () => {
    it.each([
      '/dev',
      '/dev/',
      '/dev/card',
      '/dev/body-map',
      '/dev/body-zones',
      '/dev/card/',
      '/DEV/card',
      '//dev/card',
    ])('blocks %s', (pathname) => {
      expect(isBlockedDevPath(pathname, false)).toBe(true);
    });

    it('blocks percent-encoded variants', () => {
      expect(isBlockedDevPath('/%64ev/card', false)).toBe(true);
    });

    it.each(['/', '/results', '/developers', '/devtools/x', '/account/dev', '/athletes/dev'])(
      'allows %s',
      (pathname) => {
        expect(isBlockedDevPath(pathname, false)).toBe(false);
      },
    );

    describe('when the encoding is malformed', () => {
      it.each(['/dev/%E0%A4%A', '/%64ev/%E0%A4%A', '/%44EV/card/%zz', '/dev/%'])('still blocks %s', (pathname) => {
        expect(isBlockedDevPath(pathname, false)).toBe(true);
      });

      it('does not block unrelated malformed paths', () => {
        expect(isBlockedDevPath('/results/%E0%A4%A', false)).toBe(false);
      });
    });
  });

  describe('when running in development', () => {
    it.each(['/dev', '/dev/card', '/dev/body-map', '/dev/body-zones'])('allows %s', (pathname) => {
      expect(isBlockedDevPath(pathname, true)).toBe(false);
    });
  });
});
