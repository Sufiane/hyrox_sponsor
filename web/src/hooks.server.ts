import { dev } from '$app/env';
import { error } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { isBlockedDevPath } from './lib/routing/dev-route-guard.ts';

export const handle: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);

  if (isBlockedDevPath(event.url.pathname, dev) && response.status !== 404) {
    error(404, 'Not found');
  }

  return response;
};
