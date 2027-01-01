import type { Prisma } from '@prisma/client';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { BIDDER_STRIKE_REASON } from '../common/bidder-strike-reason';
import { auctionId, bidderId } from '../common/ids';
import { recordBidderStrike } from './bidder-strike-recorder.db';
import type { BanPolicy } from './bidder-strike.policy';

const DAY_MS = 86_400_000;
const POLICY: BanPolicy = { tempBanThreshold: 3, permanentBanThreshold: 5, tempBanDays: 14, expiryDays: 180 };
const INPUT = {
  bidderId: bidderId('bidder-1'),
  auctionId: auctionId('auction-1'),
  reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED,
};

describe('recordBidderStrike', () => {
  let tx: DeepMockProxy<Prisma.TransactionClient>;

  beforeEach(() => {
    tx = mockDeep<Prisma.TransactionClient>();
    tx.$queryRaw.mockResolvedValue([{ banned_at: null, ban_expires_at: null }]);
    tx.bidderStrike.createMany.mockResolvedValue({ count: 1 });
    tx.bidderStrike.count.mockResolvedValue(1);
    tx.bidder.update.mockResolvedValue({} as never);
  });

  describe('when the bidder row is missing', () => {
    beforeEach(() => {
      tx.$queryRaw.mockResolvedValue([]);
    });

    it('rejects with bidder_not_found', async () => {
      await expect(recordBidderStrike(tx, INPUT, POLICY)).rejects.toThrow('bidder_not_found');
    });

    it('inserts no strike', async () => {
      await recordBidderStrike(tx, INPUT, POLICY).catch(() => undefined);

      expect(tx.bidderStrike.createMany).not.toHaveBeenCalled();
    });
  });

  describe('when the strike is new and below the threshold', () => {
    it('locks the bidder row before inserting', async () => {
      await recordBidderStrike(tx, INPUT, POLICY);

      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
        tx.bidderStrike.createMany.mock.invocationCallOrder[0],
      );
    });

    it('inserts the strike skipping duplicates', async () => {
      await recordBidderStrike(tx, INPUT, POLICY);

      expect(tx.bidderStrike.createMany).toHaveBeenCalledWith({
        data: [{ bidderId: 'bidder-1', reason: 'payment_failed', triggeringAuctionId: 'auction-1' }],
        skipDuplicates: true,
      });
    });

    it('counts only unreversed strikes newer than the expiry cutoff', async () => {
      await recordBidderStrike(tx, INPUT, POLICY);

      expect(tx.bidderStrike.count).toHaveBeenCalledWith({
        where: { bidderId: 'bidder-1', reversedAt: null, createdAt: { gt: expect.any(Date) } },
      });
    });

    it('reports the strike without a ban', async () => {
      await expect(recordBidderStrike(tx, INPUT, POLICY)).resolves.toEqual({
        recorded: true,
        activeCount: 1,
        ban: 'none',
      });
    });

    it('writes no ban', async () => {
      await recordBidderStrike(tx, INPUT, POLICY);

      expect(tx.bidder.update).not.toHaveBeenCalled();
    });
  });

  describe('when a strike already exists for the auction', () => {
    beforeEach(() => {
      tx.bidderStrike.createMany.mockResolvedValue({ count: 0 });
      tx.bidderStrike.count.mockResolvedValue(3);
    });

    it('reports the replay without a ban', async () => {
      await expect(recordBidderStrike(tx, INPUT, POLICY)).resolves.toEqual({
        recorded: false,
        activeCount: 3,
        ban: 'none',
      });
    });

    it('writes no ban', async () => {
      await recordBidderStrike(tx, INPUT, POLICY);

      expect(tx.bidder.update).not.toHaveBeenCalled();
    });
  });

  describe('when the strike reaches the temporary threshold on a clean bidder', () => {
    beforeEach(() => {
      tx.bidderStrike.count.mockResolvedValue(3);
    });

    it('sets a temporary ban with the strike limit reason', async () => {
      const before = Date.now();

      await recordBidderStrike(tx, INPUT, POLICY);

      const { data } = tx.bidder.update.mock.calls[0][0];

      expect(tx.bidder.update).toHaveBeenCalledWith({
        where: { id: 'bidder-1' },
        data: { bannedAt: expect.any(Date), banExpiresAt: expect.any(Date), banReason: 'strike_limit' },
      });
      expect((data.banExpiresAt as Date).getTime() - (data.bannedAt as Date).getTime()).toBe(14 * DAY_MS);
      expect((data.bannedAt as Date).getTime()).toBeGreaterThanOrEqual(before);
    });

    it('reports a temporary ban', async () => {
      await expect(recordBidderStrike(tx, INPUT, POLICY)).resolves.toEqual({
        recorded: true,
        activeCount: 3,
        ban: 'temporary',
      });
    });
  });

  describe('when the strike reaches the permanent threshold', () => {
    beforeEach(() => {
      tx.bidderStrike.count.mockResolvedValue(5);
    });

    it('sets a ban without expiry', async () => {
      await recordBidderStrike(tx, INPUT, POLICY);

      expect(tx.bidder.update).toHaveBeenCalledWith({
        where: { id: 'bidder-1' },
        data: { bannedAt: expect.any(Date), banExpiresAt: null, banReason: 'strike_limit' },
      });
    });

    it('reports a permanent ban', async () => {
      await expect(recordBidderStrike(tx, INPUT, POLICY)).resolves.toMatchObject({ ban: 'permanent' });
    });
  });

  describe('when a temporary ban is already active', () => {
    beforeEach(() => {
      tx.$queryRaw.mockResolvedValue([{ banned_at: new Date(), ban_expires_at: new Date(Date.now() + DAY_MS) }]);
      tx.bidderStrike.count.mockResolvedValue(3);
    });

    it('leaves the ban unchanged', async () => {
      await recordBidderStrike(tx, INPUT, POLICY);

      expect(tx.bidder.update).not.toHaveBeenCalled();
    });
  });
});
