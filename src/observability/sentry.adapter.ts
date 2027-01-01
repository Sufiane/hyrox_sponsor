import { Injectable } from '@nestjs/common';
import * as Sentry from '@sentry/node';
import { ErrorReporter, type ErrorContext } from './error-reporter';
import { buildSentryOptions, type SentryEnv } from './sentry-options';

export function initSentry(env: SentryEnv): boolean {
  const options = buildSentryOptions(env);

  if (options === null) {
    return false;
  }

  Sentry.init(options);

  return true;
}

@Injectable()
export class SentryErrorReporter extends ErrorReporter {
  capture(exception: unknown, context?: ErrorContext): void {
    if (!Sentry.isInitialized()) {
      return;
    }

    Sentry.withScope((scope) => {
      if (context?.route !== undefined) {
        scope.setTag('route', context.route);
      }

      Sentry.captureException(exception);
    });
  }
}
