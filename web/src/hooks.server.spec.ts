import type { RequestEvent } from '@sveltejs/kit';

const flags = vi.hoisted(() => ({ dev: false }));

vi.mock('$app/env', () => ({
  get dev(): boolean {
    return flags.dev;
  },
}));

const { handle } = await import('./hooks.server.ts');

function run(pathname: string, status: number): Promise<Response> {
  const event = { url: new URL(`http://web.test${pathname}`) } as RequestEvent;
  const resolve = vi.fn().mockResolvedValue(new Response('page', { status }));

  return Promise.resolve(handle({ event, resolve }));
}

describe('handle', () => {
  describe('when running in production', () => {
    beforeEach(() => {
      flags.dev = false;
    });

    describe('when a dev route would render', () => {
      it('throws a 404', async () => {
        await expect(run('/dev/card', 200)).rejects.toMatchObject({ status: 404 });
      });
    });

    describe('when a dev path already resolves to the not-found page', () => {
      it('passes that 404 through', async () => {
        expect((await run('/dev/card', 404)).status).toBe(404);
      });
    });

    describe('when the path is not a dev path', () => {
      it('passes the response through', async () => {
        expect((await run('/results', 200)).status).toBe(200);
      });
    });
  });

  describe('when running in development', () => {
    it('lets dev routes render', async () => {
      flags.dev = true;

      expect((await run('/dev/card', 200)).status).toBe(200);
    });
  });
});
