const mocks = vi.hoisted(() => ({
  init: vi.fn(),
}));

const ENV_KEYS = ['SENTRY_DSN', 'SENTRY_ENVIRONMENT', 'SENTRY_RELEASE', 'RAILWAY_GIT_COMMIT_SHA'];

vi.mock('$app/env', () => ({ dev: false }));
vi.mock('@sentry/sveltekit', () => ({
  init: mocks.init,
  handleErrorWithSentry: (): (() => void) => vi.fn(),
}));

async function loadHooks(): Promise<typeof import('./hooks.server.ts')> {
  vi.resetModules();

  return import('./hooks.server.ts');
}

describe('hooks.server sentry wiring', () => {
  beforeEach(() => {
    mocks.init.mockClear();

    for (const key of ENV_KEYS) {
      delete process.env[key];
    }
  });

  describe('when SENTRY_DSN is unset', () => {
    it('does not initialise sentry', async () => {
      await loadHooks();

      expect(mocks.init).not.toHaveBeenCalled();
    });

    it('still exports a handleError hook', async () => {
      const hooks = await loadHooks();

      expect(typeof hooks.handleError).toBe('function');
    });
  });

  describe('when SENTRY_DSN is blank', () => {
    it('does not initialise sentry', async () => {
      process.env.SENTRY_DSN = '  ';

      await loadHooks();

      expect(mocks.init).not.toHaveBeenCalled();
    });
  });

  describe('when SENTRY_DSN is set', () => {
    beforeEach(() => {
      process.env.SENTRY_DSN = 'https://key@o1.ingest.sentry.io/1';
    });

    it('initialises sentry once with scrubbed, release-tagged options', async () => {
      process.env.SENTRY_ENVIRONMENT = 'staging';
      process.env.RAILWAY_GIT_COMMIT_SHA = 'abc123';

      await loadHooks();

      expect(mocks.init).toHaveBeenCalledTimes(1);
      expect(mocks.init).toHaveBeenCalledWith(
        expect.objectContaining({
          dsn: 'https://key@o1.ingest.sentry.io/1',
          environment: 'staging',
          release: 'abc123',
          sendDefaultPii: false,
          tracesSampleRate: 0,
          beforeSend: expect.any(Function),
        }),
      );
    });

    it('prefers SENTRY_RELEASE over the railway commit sha', async () => {
      process.env.SENTRY_RELEASE = 'v1';
      process.env.RAILWAY_GIT_COMMIT_SHA = 'abc123';

      await loadHooks();

      expect(mocks.init).toHaveBeenCalledWith(expect.objectContaining({ release: 'v1' }));
    });
  });
});
