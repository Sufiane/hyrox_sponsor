export const RECOVERY_HEADERS: Readonly<Record<string, string>> = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

export function isRecoveryPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();

  return lower === '/pay' || lower.startsWith('/pay/');
}
