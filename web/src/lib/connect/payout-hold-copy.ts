import type { ConnectStatus, PayoutHoldKind } from './connect-api.ts';

const ACTIONS: Record<Exclude<ConnectStatus, 'READY'>, string> = {
  NOT_STARTED: 'Set up payouts',
  INCOMPLETE: 'Continue setup',
  RESTRICTED: 'Fix payout details',
};

function auctionsLabel(count: number): string {
  return count === 1 ? '1 auction' : `${count} auctions`;
}

export function payoutHoldMessage(kind: PayoutHoldKind, auctionCount: number): string {
  const label = auctionsLabel(auctionCount);

  if (kind === 'AWAITING_OPEN') {
    return `${label} waiting to open until payouts are ready.`;
  }

  return `${label} sold. Your payout is on hold until payouts are ready.`;
}

export function payoutHoldActionLabel(status: ConnectStatus): string | null {
  if (status === 'READY') {
    return null;
  }

  return ACTIONS[status];
}
