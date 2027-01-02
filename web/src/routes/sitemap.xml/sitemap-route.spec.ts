import { GET } from './+server.ts';

function event(fetch: typeof globalThis.fetch): Parameters<typeof GET>[0] {
  return {
    url: new URL('https://hyrox.example/sitemap.xml'),
    fetch,
    getClientAddress: () => '1.2.3.4',
  } as unknown as Parameters<typeof GET>[0];
}

function json(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

describe('GET /sitemap.xml', () => {
  describe('when every upstream answers', () => {
    it('serves the sitemap cached for an hour', async () => {
      const fetch = vi.fn(async (input: string | URL | Request) => {
        const url = String(input);

        if (url.includes('/public/races')) {
          return json({ items: [{ id: 'r1' }], nextCursor: null });
        }

        if (url.includes('/public/auctions')) {
          return json({ items: [], nextCursor: null, serverNow: '2027-01-01T00:00:00.000Z' });
        }

        return json({ items: [], nextCursor: null });
      });

      const response = await GET(event(fetch as unknown as typeof globalThis.fetch));

      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toContain('application/xml');
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=3600');
      expect(await response.text()).toContain('<loc>https://hyrox.example/results/r1</loc>');
    });
  });

  describe('when the upstream api is unreachable', () => {
    let warn: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    afterEach(() => {
      warn.mockRestore();
    });

    it('serves the static routes with a short cache and logs a warning', async () => {
      const fetch = vi.fn().mockRejectedValue(new Error('down'));

      const response = await GET(event(fetch));
      const body = await response.text();

      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=60');
      expect(body).toContain('<loc>https://hyrox.example/athletes</loc>');
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });
});
