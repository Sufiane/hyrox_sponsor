import type { PublicAuctionStatus } from '@hyrox-sponsor/shared/public-auction';

export type AuctionPhase = 'scheduled' | 'open' | 'closing' | 'closed';

export function derivePhase(status: PublicAuctionStatus, remainingToCloseMs: number): AuctionPhase {
  if (status === 'CLOSED') {
    return 'closed';
  }

  if (status === 'SCHEDULED') {
    return 'scheduled';
  }

  return remainingToCloseMs <= 0 ? 'closing' : 'open';
}
