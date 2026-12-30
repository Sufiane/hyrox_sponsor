import type { ApiResult } from '../results/api-result.ts';
import type { BidderTokenStore } from '../bidder/bidder-token-store.ts';
import { portalErrorMessage } from './portal-errors.ts';

export type PortalState<T> =
  | { kind: 'loading' }
  | { kind: 'signed_out'; expired: boolean }
  | { kind: 'not_found' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; value: T };

export async function loadPortalState<T>(
  tokenStore: BidderTokenStore,
  fetcher: (token: string | null) => Promise<ApiResult<T>>,
): Promise<PortalState<T>> {
  const token = tokenStore.get();

  if (token == null) {
    return { kind: 'signed_out', expired: false };
  }

  const result = await fetcher(token);

  if (result.ok) {
    return { kind: 'ready', value: result.value };
  }

  if (result.status === 401) {
    tokenStore.clear();

    return { kind: 'signed_out', expired: true };
  }

  if (result.status === 404) {
    return { kind: 'not_found' };
  }

  return { kind: 'error', message: portalErrorMessage(result.code, result.status) };
}
