import { RECOVERY_HEADERS, isRecoveryPath } from './recovery-headers.ts';

describe('isRecoveryPath', () => {
  it.each(['/pay', '/pay/abc', '/PAY/abc', '/pay/abc/x'])('matches %s', (pathname) => {
    expect(isRecoveryPath(pathname)).toBe(true);
  });

  it.each(['/payments', '/auctions/pay', '/', '/payouts/x'])('does not match %s', (pathname) => {
    expect(isRecoveryPath(pathname)).toBe(false);
  });
});

describe('RECOVERY_HEADERS', () => {
  it('blocks indexing, referrers and caching', () => {
    expect(RECOVERY_HEADERS).toEqual({
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
  });
});
