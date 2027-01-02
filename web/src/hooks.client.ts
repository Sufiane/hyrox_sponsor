import * as Sentry from '@sentry/sveltekit';
import type { HandleClientError } from '@sveltejs/kit/hooks';
import { buildSentryOptions } from './lib/observability/sentry-options.ts';

const sentryOptions = buildSentryOptions({
  dsn: import.meta.env.VITE_SENTRY_DSN,
  environment: import.meta.env.VITE_SENTRY_ENVIRONMENT,
  fallbackEnvironment: import.meta.env.MODE,
  release: import.meta.env.VITE_SENTRY_RELEASE,
});

if (sentryOptions) {
  Sentry.init(sentryOptions);
}

export const handleError: HandleClientError = Sentry.handleErrorWithSentry();
