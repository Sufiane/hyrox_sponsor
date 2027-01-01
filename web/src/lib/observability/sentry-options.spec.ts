import { buildSentryOptions } from './sentry-options.ts';
import { scrubSentryEvent } from './sentry-scrub.ts';

describe('buildSentryOptions', () => {
  describe('when the dsn is missing', () => {
    it.each([undefined, '', '   '])('returns null for %j', (dsn) => {
      expect(buildSentryOptions({ dsn, environment: 'production', fallbackEnvironment: 'production' })).toBeNull();
    });
  });

  describe('when the dsn is set', () => {
    it('returns privacy-safe options', () => {
      const options = buildSentryOptions({
        dsn: ' https://k@o.ingest.sentry.io/1 ',
        environment: 'staging',
        fallbackEnvironment: 'production',
        release: 'abc',
      });

      expect(options).toMatchObject({
        dsn: 'https://k@o.ingest.sentry.io/1',
        environment: 'staging',
        release: 'abc',
        sendDefaultPii: false,
        tracesSampleRate: 0,
        beforeSend: scrubSentryEvent,
      });
    });

    it('falls back when the environment is blank', () => {
      const options = buildSentryOptions({
        dsn: 'https://k@o.ingest.sentry.io/1',
        environment: '  ',
        fallbackEnvironment: 'production',
      });

      expect(options?.environment).toBe('production');
    });

    it('falls back when the release is blank', () => {
      const options = buildSentryOptions({
        dsn: 'https://k@o.ingest.sentry.io/1',
        fallbackEnvironment: 'production',
        release: ' ',
        fallbackRelease: ' sha1 ',
      });

      expect(options?.release).toBe('sha1');
    });

    it('omits a blank release', () => {
      const options = buildSentryOptions({
        dsn: 'https://k@o.ingest.sentry.io/1',
        fallbackEnvironment: 'production',
        release: ' ',
      });

      expect(options).not.toHaveProperty('release');
    });
  });
});
