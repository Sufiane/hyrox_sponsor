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
const BID_INDEX_KEY = 'own-bid-index';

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

function parseIndex(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? '[]');

    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : [];
  } catch {
    return [];
  }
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
      safely(() => {
        const index = parseIndex(storage?.getItem(BID_INDEX_KEY) ?? null);

        storage?.setItem(bidKey(auctionId), JSON.stringify(bid));

        if (!index.includes(auctionId)) {
          storage?.setItem(BID_INDEX_KEY, JSON.stringify([...index, auctionId]));
        }
      }, undefined);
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
      safely(() => {
        for (const auctionId of parseIndex(storage?.getItem(BID_INDEX_KEY) ?? null)) {
          storage?.removeItem(bidKey(auctionId));
        }

        storage?.removeItem(BID_INDEX_KEY);
        storage?.removeItem(CARD_READY_KEY);
      }, undefined);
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
