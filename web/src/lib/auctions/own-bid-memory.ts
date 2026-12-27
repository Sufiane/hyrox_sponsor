import type { TokenStorage } from '../bidder/bidder-token-store.ts';

export interface OwnBid {
  amountCents: number;
  placedAt: string;
}

export interface OwnBidMemory {
  getBid(auctionId: string): OwnBid | null;
  setBid(auctionId: string, bid: OwnBid): void;
  isCardReady(): boolean;
  setCardReady(ready: boolean): void;
  clear(): void;
}

export type BidStanding = 'none' | 'leading' | 'outbid';

const CARD_READY_KEY = 'bidder-card-ready';
const BID_KEY_PREFIX = 'own-bid:';

function bidKey(auctionId: string): string {
  return `${BID_KEY_PREFIX}${auctionId}`;
}

function parseBid(raw: string | null): OwnBid | null {
  if (raw == null) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<OwnBid>;

    if (typeof parsed.amountCents === 'number' && typeof parsed.placedAt === 'string') {
      return { amountCents: parsed.amountCents, placedAt: parsed.placedAt };
    }
  } catch {
    return null;
  }

  return null;
}

function safely<T>(action: () => T, fallback: T): T {
  try {
    return action();
  } catch {
    return fallback;
  }
}

export function createOwnBidMemory(storage: TokenStorage | null): OwnBidMemory {
  const bids = new Map<string, OwnBid>();
  let cardReady = false;

  return {
    getBid(auctionId: string): OwnBid | null {
      return bids.get(auctionId) ?? safely(() => parseBid(storage?.getItem(bidKey(auctionId)) ?? null), null);
    },

    setBid(auctionId: string, bid: OwnBid): void {
      bids.set(auctionId, bid);
      safely(() => storage?.setItem(bidKey(auctionId), JSON.stringify(bid)), undefined);
    },

    isCardReady(): boolean {
      return cardReady || safely(() => storage?.getItem(CARD_READY_KEY) === '1', false);
    },

    setCardReady(ready: boolean): void {
      cardReady = ready;

      if (ready) {
        safely(() => storage?.setItem(CARD_READY_KEY, '1'), undefined);

        return;
      }

      safely(() => storage?.removeItem(CARD_READY_KEY), undefined);
    },

    clear(): void {
      bids.clear();
      cardReady = false;
      safely(() => storage?.removeItem(CARD_READY_KEY), undefined);
    },
  };
}

export function deriveBidStanding(detail: { currentBidCents: number | null }, own: OwnBid | null): BidStanding {
  if (own == null || detail.currentBidCents == null) {
    return 'none';
  }

  return detail.currentBidCents > own.amountCents ? 'outbid' : 'leading';
}

export function isOwnHistoryBid(bid: { amountCents: number; placedAt: string }, own: OwnBid | null): boolean {
  return own != null && bid.amountCents === own.amountCents && bid.placedAt === own.placedAt;
}
