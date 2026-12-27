import type { TokenStorage } from '../bidder/bidder-token-store.ts';
import { createOwnBidMemory, deriveBidStanding, isOwnHistoryBid } from './own-bid-memory.ts';

const OWN = { amountCents: 12_000, placedAt: '2999-01-01T11:00:00.000Z' };

function fakeStorage(): TokenStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();

  return {
    data,
    getItem(key: string): string | null {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      data.set(key, value);
    },
    removeItem(key: string): void {
      data.delete(key);
    },
  };
}

function throwingStorage(): TokenStorage {
  const fail = (): never => {
    throw new Error('blocked');
  };

  return { getItem: fail, setItem: fail, removeItem: fail };
}

describe('createOwnBidMemory', () => {
  describe('when storage works', () => {
    it('round-trips a bid per auction', () => {
      const storage = fakeStorage();
      const memory = createOwnBidMemory(storage);

      memory.setBid('a1', OWN);

      expect(createOwnBidMemory(storage).getBid('a1')).toEqual(OWN);
      expect(memory.getBid('a2')).toBeNull();
    });

    it('stores the card ready flag until cleared', () => {
      const storage = fakeStorage();
      const memory = createOwnBidMemory(storage);

      memory.setCardReady(true);

      expect(createOwnBidMemory(storage).isCardReady()).toBe(true);

      memory.setCardReady(false);

      expect(createOwnBidMemory(storage).isCardReady()).toBe(false);
    });

    it('forgets the flag on clear', () => {
      const memory = createOwnBidMemory(fakeStorage());

      memory.setCardReady(true);
      memory.clear();

      expect(memory.isCardReady()).toBe(false);
    });

    it('forgets every stored bid on clear', () => {
      const storage = fakeStorage();
      const memory = createOwnBidMemory(storage);

      memory.setBid('a1', OWN);
      memory.setBid('a2', OWN);
      createOwnBidMemory(storage).clear();

      expect(createOwnBidMemory(storage).getBid('a1')).toBeNull();
      expect(createOwnBidMemory(storage).getBid('a2')).toBeNull();
    });

    it('ignores a corrupt stored bid', () => {
      const storage = fakeStorage();

      storage.setItem('own-bid:a1', '{nope');

      expect(createOwnBidMemory(storage).getBid('a1')).toBeNull();
    });
  });

  describe('when storage throws', () => {
    it('keeps state in memory for the page lifetime', () => {
      const memory = createOwnBidMemory(throwingStorage());

      memory.setBid('a1', OWN);
      memory.setCardReady(true);

      expect(memory.getBid('a1')).toEqual(OWN);
      expect(memory.isCardReady()).toBe(true);
    });
  });

  describe('when there is no storage', () => {
    it('keeps state in memory', () => {
      const memory = createOwnBidMemory(null);

      memory.setBid('a1', OWN);

      expect(memory.getBid('a1')).toEqual(OWN);
    });
  });
});

describe('deriveBidStanding', () => {
  describe('when there is no own bid', () => {
    it('is none', () => {
      expect(deriveBidStanding({ currentBidCents: 12_000 }, null)).toBe('none');
    });
  });

  describe('when the current bid equals the own bid', () => {
    it('is leading', () => {
      expect(deriveBidStanding({ currentBidCents: 12_000 }, OWN)).toBe('leading');
    });
  });

  describe('when the current bid is higher', () => {
    it('is outbid', () => {
      expect(deriveBidStanding({ currentBidCents: 12_600 }, OWN)).toBe('outbid');
    });
  });

  describe('when the current bid is unknown', () => {
    it('is none', () => {
      expect(deriveBidStanding({ currentBidCents: null }, OWN)).toBe('none');
    });
  });
});

describe('isOwnHistoryBid', () => {
  it('matches amount and time', () => {
    expect(isOwnHistoryBid({ ...OWN }, OWN)).toBe(true);
  });

  it('rejects another time or amount or no own bid', () => {
    expect(isOwnHistoryBid({ ...OWN, placedAt: 'x' }, OWN)).toBe(false);
    expect(isOwnHistoryBid({ ...OWN, amountCents: 1 }, OWN)).toBe(false);
    expect(isOwnHistoryBid(OWN, null)).toBe(false);
  });
});
