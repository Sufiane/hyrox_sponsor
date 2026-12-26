import { dev } from '$app/env';
import type { Reroute } from '@sveltejs/kit/hooks';
import { isBlockedDevPath } from './lib/routing/dev-route-guard.ts';

export const NOT_FOUND_PATH = '/__not-found__';

export const reroute: Reroute = ({ url }) => {
  if (isBlockedDevPath(url.pathname, dev)) {
    return NOT_FOUND_PATH;
  }
};
