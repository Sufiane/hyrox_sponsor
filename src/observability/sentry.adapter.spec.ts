import * as Sentry from '@sentry/node';
import { initSentry, SentryErrorReporter } from './sentry.adapter';

vi.mock('@sentry/node', () => ({
  init: vi.fn(),
  isInitialized: vi.fn(),
  withScope: vi.fn(),
  captureException: vi.fn(),
}));

describe('initSentry', () => {
  beforeEach(() => {
    vi.mocked(Sentry.init).mockClear();
  });

  describe('when SENTRY_DSN is unset', () => {
    it('does not init and returns false', () => {
      expect(initSentry({})).toBe(false);
      expect(Sentry.init).not.toHaveBeenCalled();
    });
  });

  describe('when SENTRY_DSN is set', () => {
    it('inits with the built options and returns true', () => {
      const result = initSentry({ SENTRY_DSN: 'https://k@h/1', NODE_ENV: 'production', SENTRY_RELEASE: 'v1' });

      expect(result).toBe(true);
      expect(Sentry.init).toHaveBeenCalledWith(
        expect.objectContaining({
          dsn: 'https://k@h/1',
          environment: 'production',
          release: 'v1',
          sendDefaultPii: false,
          tracesSampleRate: 0,
        }),
      );
    });
  });
});

describe('SentryErrorReporter', () => {
  const setTag = vi.fn();
  const error = new Error('boom');
  let reporter: SentryErrorReporter;

  beforeEach(() => {
    setTag.mockClear();
    vi.mocked(Sentry.captureException).mockClear();
    vi.mocked(Sentry.withScope).mockImplementation(((callback: (scope: unknown) => void) => {
      callback({ setTag });
    }) as never);
    reporter = new SentryErrorReporter();
  });

  describe('when sentry is not initialised', () => {
    beforeEach(() => {
      vi.mocked(Sentry.isInitialized).mockReturnValue(false);
      reporter.capture(error, { route: '/bids' });
    });

    it('does nothing', () => {
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });
  });

  describe('when sentry is initialised', () => {
    beforeEach(() => {
      vi.mocked(Sentry.isInitialized).mockReturnValue(true);
    });

    describe('and a route is given', () => {
      beforeEach(() => {
        reporter.capture(error, { route: '/bids' });
      });

      it('captures the exception', () => {
        expect(Sentry.captureException).toHaveBeenCalledWith(error);
      });

      it('tags the route', () => {
        expect(setTag).toHaveBeenCalledWith('route', '/bids');
      });
    });

    describe('and no route is given', () => {
      beforeEach(() => {
        reporter.capture(error);
      });

      it('captures without a route tag', () => {
        expect(Sentry.captureException).toHaveBeenCalledWith(error);
        expect(setTag).not.toHaveBeenCalled();
      });
    });
  });
});
