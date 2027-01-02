import { HttpException, NotFoundException } from '@nestjs/common';
import { NotFoundError, InvalidValueError } from '../common/domain-error';
import { StripeUnavailableError } from '../common/stripe-errors';
import { buildSentryOptions, dropClientErrors, type SentryOptions } from './sentry-options';

describe('buildSentryOptions', () => {
  describe('when SENTRY_DSN is missing', () => {
    it('returns null', () => {
      expect(buildSentryOptions({})).toBeNull();
    });
  });

  describe('when SENTRY_DSN is blank', () => {
    it('returns null', () => {
      expect(buildSentryOptions({ SENTRY_DSN: '   ' })).toBeNull();
    });
  });

  describe('when SENTRY_DSN is set', () => {
    let options: SentryOptions;

    beforeEach(() => {
      options = buildSentryOptions({ SENTRY_DSN: 'https://key@o1.ingest.sentry.io/2' }) as SentryOptions;
    });

    it('passes the dsn', () => {
      expect(options.dsn).toBe('https://key@o1.ingest.sentry.io/2');
    });

    it('disables default pii', () => {
      expect(options.sendDefaultPii).toBe(false);
    });

    it('disables tracing', () => {
      expect(options.tracesSampleRate).toBe(0);
    });

    it('defaults environment to development', () => {
      expect(options.environment).toBe('development');
    });

    it('leaves release undefined', () => {
      expect(options.release).toBeUndefined();
    });

    it('scrubs events in beforeSend', () => {
      const event = options.beforeSend({ user: { id: '1' }, message: 'x' }, {});

      expect(event).toEqual({ message: 'x' });
    });
  });

  describe('when NODE_ENV is set', () => {
    it('uses it as environment', () => {
      const options = buildSentryOptions({ SENTRY_DSN: 'https://k@h/1', NODE_ENV: 'production' });

      expect(options?.environment).toBe('production');
    });
  });

  describe('when SENTRY_ENVIRONMENT is set', () => {
    it('prefers it over NODE_ENV', () => {
      const options = buildSentryOptions({
        SENTRY_DSN: 'https://k@h/1',
        NODE_ENV: 'production',
        SENTRY_ENVIRONMENT: 'staging',
      });

      expect(options?.environment).toBe('staging');
    });
  });

  describe('when SENTRY_ENVIRONMENT is blank', () => {
    it('falls back to NODE_ENV', () => {
      const options = buildSentryOptions({
        SENTRY_DSN: 'https://k@h/1',
        NODE_ENV: 'production',
        SENTRY_ENVIRONMENT: '  ',
      });

      expect(options?.environment).toBe('production');
    });
  });

  describe('when SENTRY_ENVIRONMENT and NODE_ENV are blank', () => {
    it('falls back to development', () => {
      const options = buildSentryOptions({ SENTRY_DSN: 'https://k@h/1', NODE_ENV: '', SENTRY_ENVIRONMENT: '' });

      expect(options?.environment).toBe('development');
    });
  });

  describe('when SENTRY_RELEASE is blank', () => {
    it('falls back to RAILWAY_GIT_COMMIT_SHA', () => {
      const options = buildSentryOptions({
        SENTRY_DSN: 'https://k@h/1',
        SENTRY_RELEASE: ' ',
        RAILWAY_GIT_COMMIT_SHA: 'abc123',
      });

      expect(options?.release).toBe('abc123');
    });
  });

  describe('when SENTRY_RELEASE and RAILWAY_GIT_COMMIT_SHA are blank', () => {
    it('leaves release undefined', () => {
      const options = buildSentryOptions({
        SENTRY_DSN: 'https://k@h/1',
        SENTRY_RELEASE: '',
        RAILWAY_GIT_COMMIT_SHA: '',
      });

      expect(options?.release).toBeUndefined();
    });
  });

  describe('when only RAILWAY_GIT_COMMIT_SHA is set', () => {
    it('uses it as release', () => {
      const options = buildSentryOptions({ SENTRY_DSN: 'https://k@h/1', RAILWAY_GIT_COMMIT_SHA: 'abc123' });

      expect(options?.release).toBe('abc123');
    });
  });

  describe('when SENTRY_RELEASE is set', () => {
    it('prefers it over the commit sha', () => {
      const options = buildSentryOptions({
        SENTRY_DSN: 'https://k@h/1',
        SENTRY_RELEASE: 'v1',
        RAILWAY_GIT_COMMIT_SHA: 'abc123',
      });

      expect(options?.release).toBe('v1');
    });
  });
});

describe('dropClientErrors', () => {
  const event = { message: 'boom' };

  describe('when the original exception is a 4xx HttpException', () => {
    it('drops the event', () => {
      expect(dropClientErrors(event, { originalException: new NotFoundException() })).toBeNull();
    });
  });

  describe('when the original exception is a 5xx HttpException', () => {
    it('keeps the event', () => {
      expect(dropClientErrors(event, { originalException: new HttpException('x', 503) })).toEqual(event);
    });
  });

  describe('when the original exception is a DomainError mapped below 500', () => {
    it('drops the event', () => {
      expect(dropClientErrors(event, { originalException: new NotFoundError('x') })).toBeNull();
      expect(dropClientErrors(event, { originalException: new InvalidValueError('x') })).toBeNull();
    });
  });

  describe('when the original exception is a DomainError mapped to 5xx', () => {
    it('keeps the event', () => {
      expect(dropClientErrors(event, { originalException: new StripeUnavailableError() })).toEqual(event);
    });
  });

  describe('when the original exception is a plain error', () => {
    it('keeps the event', () => {
      expect(dropClientErrors(event, { originalException: new Error('x') })).toEqual(event);
    });
  });

  describe('when there is no original exception', () => {
    it('keeps the event', () => {
      expect(dropClientErrors(event, {})).toEqual(event);
    });
  });
});
