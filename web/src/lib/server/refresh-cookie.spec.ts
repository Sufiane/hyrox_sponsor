import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './refresh-cookie.ts';
import { clearRefreshToken, readRefreshToken, writeRefreshToken } from './refresh-cookie.ts';
import { createFakeJar } from './fake-jar.ts';

describe('refresh cookie', () => {
  describe('writeRefreshToken', () => {
    describe('when secure is true', () => {
      it('sets an httpOnly strict cookie scoped to /session', () => {
        const jar = createFakeJar();

        writeRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, 'tok', {
          secure: true,
          maxAgeSeconds: 2_592_000,
        });

        expect(jar.sets).toEqual([
          {
            name: 'hyrox_refresh',
            value: 'tok',
            options: {
              path: '/session',
              httpOnly: true,
              sameSite: 'strict',
              secure: true,
              maxAge: 2_592_000,
            },
          },
        ]);
      });
    });

    describe('when secure is false', () => {
      it('passes secure false through', () => {
        const jar = createFakeJar();

        writeRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH, 'tok', { secure: false, maxAgeSeconds: 60 });

        expect(jar.sets[0].options).toMatchObject({ secure: false, maxAge: 60 });
      });
    });

    describe('when the cookie name and path are staff scoped', () => {
      it('writes the staff cookie on the staff path', () => {
        const jar = createFakeJar();

        writeRefreshToken(jar, 'hyrox_staff_refresh', '/staff/session', 'tok', {
          secure: true,
          maxAgeSeconds: 2_592_000,
        });

        expect(jar.sets[0]).toMatchObject({ name: 'hyrox_staff_refresh', options: { path: '/staff/session' } });
      });
    });
  });

  describe('readRefreshToken', () => {
    describe('when the cookie is set', () => {
      it('returns the token', () => {
        expect(readRefreshToken(createFakeJar('tok'), REFRESH_COOKIE_NAME)).toBe('tok');
      });
    });

    describe('when the cookie is missing', () => {
      it('returns null', () => {
        expect(readRefreshToken(createFakeJar(undefined), REFRESH_COOKIE_NAME)).toBeNull();
      });
    });

    describe('when the cookie is empty', () => {
      it('returns null', () => {
        expect(readRefreshToken(createFakeJar(''), REFRESH_COOKIE_NAME)).toBeNull();
      });
    });
  });

  describe('clearRefreshToken', () => {
    it('deletes the cookie on its path', () => {
      const jar = createFakeJar('tok');

      clearRefreshToken(jar, REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH);

      expect(jar.deletes).toEqual([{ name: 'hyrox_refresh', options: { path: '/session' } }]);
    });
  });
});
