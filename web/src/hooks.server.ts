import { dev } from '$app/env';
import * as Sentry from '@sentry/sveltekit';
import { error } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { buildSentryOptions } from './lib/observability/sentry-options.ts';
import { isBlockedDevPath } from './lib/routing/dev-route-guard.ts';
import { RECOVERY_HEADERS, isRecoveryPath } from './lib/routing/recovery-headers.ts';

const sentryOptions = buildSentryOptions({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.SENTRY_ENVIRONMENT,
  fallbackEnvironment: import.meta.env.MODE,
  release: process.env.SENTRY_RELEASE,
  fallbackRelease: process.env.RAILWAY_GIT_COMMIT_SHA,
});

if (sentryOptions) {
  Sentry.init(sentryOptions);
}

export const handleError: HandleServerError = Sentry.handleErrorWithSentry();

export const handle: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);

  if (isBlockedDevPath(event.url.pathname, dev) && response.status !== 404) {
    error(404, 'Not found');
  }

  if (isRecoveryPath(event.url.pathname)) {
    for (const [name, value] of Object.entries(RECOVERY_HEADERS)) {
      response.headers.set(name, value);
    }
  }

  return response;
};
