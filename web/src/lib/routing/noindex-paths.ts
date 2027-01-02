export const NOINDEX_PREFIXES: readonly string[] = [
  '/account',
  '/staff',
  '/bidder',
  '/pay',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/session',
  '/results/submit',
  '/dev',
  '/terms',
  '/privacy',
];

export const NOINDEX_HEADERS: Readonly<Record<string, string>> = {
  'X-Robots-Tag': 'noindex, nofollow',
};

export function isNoindexPath(pathname: string): boolean {
  const lower = pathname.toLowerCase();

  return NOINDEX_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`));
}

const CRAWLABLE_NOINDEX_PREFIXES: readonly string[] = ['/terms', '/privacy'];

export const ROBOTS_DISALLOW_PREFIXES: readonly string[] = NOINDEX_PREFIXES.filter(
  (prefix) => !CRAWLABLE_NOINDEX_PREFIXES.includes(prefix),
);
