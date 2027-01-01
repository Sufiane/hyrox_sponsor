const mocks = vi.hoisted(() => ({ init: vi.fn() }));

vi.mock('@sentry/sveltekit', () => ({
  init: mocks.init,
  handleErrorWithSentry: (): (() => void) => vi.fn(),
}));

async function loadHooks(): Promise<typeof import('./hooks.client.ts')> {
  vi.resetModules();

  return import('./hooks.client.ts');
}

describe('hooks.client sentry wiring', () => {
  beforeEach(() => {
    mocks.init.mockClear();
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe('when VITE_SENTRY_DSN is unset', () => {
    it('does not initialise sentry', async () => {
      vi.stubEnv('VITE_SENTRY_DSN', '');

      await loadHooks();

      expect(mocks.init).not.toHaveBeenCalled();
    });

    it('still exports a handleError hook', async () => {
      vi.stubEnv('VITE_SENTRY_DSN', '');

      const hooks = await loadHooks();

      expect(typeof hooks.handleError).toBe('function');
    });
  });

  describe('when VITE_SENTRY_DSN is set', () => {
    it('initialises sentry with scrubbed, tagged options', async () => {
      vi.stubEnv('VITE_SENTRY_DSN', 'https://key@o1.ingest.sentry.io/2');
      vi.stubEnv('VITE_SENTRY_ENVIRONMENT', 'staging');
      vi.stubEnv('VITE_SENTRY_RELEASE', 'abc123');

      await loadHooks();

      expect(mocks.init).toHaveBeenCalledTimes(1);
      expect(mocks.init).toHaveBeenCalledWith(
        expect.objectContaining({
          dsn: 'https://key@o1.ingest.sentry.io/2',
          environment: 'staging',
          release: 'abc123',
          sendDefaultPii: false,
          tracesSampleRate: 0,
          beforeSend: expect.any(Function),
        }),
      );
    });
  });
});
