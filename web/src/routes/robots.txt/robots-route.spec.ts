import { GET } from './+server.ts';

function call(origin: string): Promise<Response> {
  return Promise.resolve(GET({ url: new URL(`${origin}/robots.txt`) } as Parameters<typeof GET>[0]));
}

describe('GET /robots.txt', () => {
  describe('when requested', () => {
    let body: string;
    let response: Response;

    beforeEach(async () => {
      response = await call('https://hyrox.example');
      body = await response.text();
    });

    it('is cacheable plain text', () => {
      expect(response.headers.get('Content-Type')).toContain('text/plain');
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
    });

    it('allows the site', () => {
      expect(body).toContain('User-agent: *\nAllow: /\n');
    });

    it('disallows each private prefix by subtree and exact path only', () => {
      for (const prefix of ['/account', '/staff', '/bidder', '/pay', '/login', '/results/submit', '/dev']) {
        expect(body).toContain(`Disallow: ${prefix}/\n`);
        expect(body).toContain(`Disallow: ${prefix}$\n`);
      }

      expect(body).not.toMatch(/Disallow: \/pay\n/);
    });

    it('leaves the noindex legal pages crawlable', () => {
      expect(body).not.toContain('Disallow: /terms');
      expect(body).not.toContain('Disallow: /privacy');
    });

    it('links the sitemap', () => {
      expect(body).toContain('Sitemap: https://hyrox.example/sitemap.xml');
    });
  });
});
