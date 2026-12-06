export const REFRESH_COOKIE_NAME = 'hyrox_refresh';
export const REFRESH_COOKIE_PATH = '/session';

export interface CookieOptions {
  path: string;
  httpOnly: boolean;
  sameSite: 'strict';
  secure: boolean;
  maxAge: number;
}

export interface CookieJar {
  get(name: string): string | undefined;
  set(name: string, value: string, options: CookieOptions): void;
  delete(name: string, options: { path: string }): void;
}

export interface RefreshCookieConfig {
  secure: boolean;
  maxAgeSeconds: number;
}

export function readRefreshToken(jar: CookieJar, cookieName: string): string | null {
  const token = jar.get(cookieName);

  return token == null || token === '' ? null : token;
}

export function writeRefreshToken(
  jar: CookieJar,
  cookieName: string,
  cookiePath: string,
  token: string,
  config: RefreshCookieConfig,
): void {
  jar.set(cookieName, token, {
    path: cookiePath,
    httpOnly: true,
    sameSite: 'strict',
    secure: config.secure,
    maxAge: config.maxAgeSeconds,
  });
}

export function clearRefreshToken(jar: CookieJar, cookieName: string, cookiePath: string): void {
  jar.delete(cookieName, { path: cookiePath });
}
