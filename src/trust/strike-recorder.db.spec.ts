import type { Prisma } from '@prisma/client';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId, auctionId } from '../common/ids';
import { STRIKE_REASON } from '../common/strike-reason';
import { recordStrike } from './strike-recorder.db';

const input = {
  athleteId: athleteId('athlete-1'),
  auctionId: auctionId('auction-1'),
  reason: STRIKE_REASON.PROOF_MISSED_DEADLINE,
};

describe('recordStrike', () => {
  let tx: DeepMockProxy<Prisma.TransactionClient>;

  beforeEach(() => {
    tx = mockDeep<Prisma.TransactionClient>();
    tx.$queryRaw.mockResolvedValue([{ id: 'athlete-1', is_banned: false }]);
    tx.strike.createMany.mockResolvedValue({ count: 1 });
    tx.strike.count.mockResolvedValue(1);
    tx.athlete.update.mockResolvedValue({} as never);
    tx.refreshToken.updateMany.mockResolvedValue({ count: 0 });
  });

  describe('when the strike is new and the athlete ends below the threshold', () => {
    it('locks the athlete row before inserting the strike', async () => {
      await recordStrike(tx, input);

      expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(tx.strike.createMany.mock.invocationCallOrder[0]);
    });

    it('inserts the strike skipping duplicates', async () => {
      await recordStrike(tx, input);

      expect(tx.strike.createMany).toHaveBeenCalledWith({
        data: [{ athleteId: 'athlete-1', reason: 'proof_missed_deadline', triggeringAuctionId: 'auction-1' }],
        skipDuplicates: true,
      });
    });

    it('counts only active strikes', async () => {
      await recordStrike(tx, input);

      expect(tx.strike.count).toHaveBeenCalledWith({
        where: { athleteId: 'athlete-1', OR: [{ excludedFromCount: null }, { excludedFromCount: false }] },
      });
    });

    it('writes the rollup without any ban field', async () => {
      await recordStrike(tx, input);

      expect(tx.athlete.update).toHaveBeenCalledWith({ where: { id: 'athlete-1' }, data: { strikeCount: 1 } });
    });

    it('does not revoke refresh tokens', async () => {
      await recordStrike(tx, input);

      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('reports a recorded strike that did not ban', async () => {
      await expect(recordStrike(tx, input)).resolves.toEqual({
        recorded: true,
        activeCount: 1,
        newlyBanned: false,
        bannedAt: null,
      });
    });
  });

  describe('when the strike brings the athlete to the threshold', () => {
    beforeEach(() => {
      tx.strike.count.mockResolvedValue(3);
    });

    it('bans the athlete with the strike limit reason', async () => {
      await recordStrike(tx, input);

      expect(tx.athlete.update).toHaveBeenCalledWith({
        where: { id: 'athlete-1' },
        data: { strikeCount: 3, isBanned: true, bannedAt: expect.any(Date), banReason: 'strike_limit' },
      });
    });

    it('revokes the active refresh tokens', async () => {
      await recordStrike(tx, input);

      expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { athleteId: 'athlete-1', revokedAt: null },
        data: { revokedAt: expect.any(Date) },
      });
    });

    it('reports the new ban', async () => {
      await expect(recordStrike(tx, input)).resolves.toEqual({
        recorded: true,
        activeCount: 3,
        newlyBanned: true,
        bannedAt: expect.any(Date),
      });
    });
  });

  describe('when the athlete is already banned', () => {
    beforeEach(() => {
      tx.$queryRaw.mockResolvedValue([{ id: 'athlete-1', is_banned: true }]);
      tx.strike.count.mockResolvedValue(4);
    });

    it('still records the strike and the rollup without a second ban write', async () => {
      await recordStrike(tx, input);

      expect(tx.athlete.update).toHaveBeenCalledWith({ where: { id: 'athlete-1' }, data: { strikeCount: 4 } });
    });

    it('does not revoke tokens again', async () => {
      await recordStrike(tx, input);

      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('reports no new ban', async () => {
      await expect(recordStrike(tx, input)).resolves.toEqual({
        recorded: true,
        activeCount: 4,
        newlyBanned: false,
        bannedAt: null,
      });
    });
  });

  describe('when a strike already exists for the auction', () => {
    beforeEach(() => {
      tx.strike.createMany.mockResolvedValue({ count: 0 });
      tx.strike.count.mockResolvedValue(3);
    });

    it('writes no rollup and no ban', async () => {
      await recordStrike(tx, input);

      expect(tx.athlete.update).not.toHaveBeenCalled();
      expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
    });

    it('reports nothing recorded', async () => {
      await expect(recordStrike(tx, input)).resolves.toEqual({
        recorded: false,
        activeCount: 3,
        newlyBanned: false,
        bannedAt: null,
      });
    });
  });

  describe('when the athlete does not exist', () => {
    beforeEach(() => {
      tx.$queryRaw.mockResolvedValue([]);
    });

    it('throws and writes no strike', async () => {
      await expect(recordStrike(tx, input)).rejects.toThrow('athlete_not_found');
      expect(tx.strike.createMany).not.toHaveBeenCalled();
    });
  });
});
