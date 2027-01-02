import { dev } from '$app/env';
import { error } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { isBlockedDevPath } from './lib/routing/dev-route-guard.ts';
import { NOINDEX_HEADERS, isNoindexPath } from './lib/routing/noindex-paths.ts';
import { RECOVERY_HEADERS, isRecoveryPath } from './lib/routing/recovery-headers.ts';

export const handle: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);

  if (isBlockedDevPath(event.url.pathname, dev) && response.status !== 404) {
    error(404, 'Not found');
  }

  if (isRecoveryPath(event.url.pathname)) {
    for (const [name, value] of Object.entries(RECOVERY_HEADERS)) {
      response.headers.set(name, value);
    }
  } else if (isNoindexPath(event.url.pathname)) {
    for (const [name, value] of Object.entries(NOINDEX_HEADERS)) {
      response.headers.set(name, value);
    }
  }

  return response;
};
