import { ROBOTS_DISALLOW_PREFIXES } from '../../lib/routing/noindex-paths.ts';
import { absoluteUrl, resolveSiteOrigin } from '../../lib/seo/seo.ts';
import type { RequestHandler } from './$types';

export const prerender = false;

export const GET: RequestHandler = ({ url }) => {
  const origin = resolveSiteOrigin(import.meta.env.VITE_SITE_URL, url.origin);
  const lines = [
    'User-agent: *',
    'Allow: /',
    ...ROBOTS_DISALLOW_PREFIXES.flatMap((prefix) => [`Disallow: ${prefix}/`, `Disallow: ${prefix}$`]),
    '',
    `Sitemap: ${absoluteUrl(origin, '/sitemap.xml')}`,
    '',
  ];

  return new Response(lines.join('\n'), {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
};
