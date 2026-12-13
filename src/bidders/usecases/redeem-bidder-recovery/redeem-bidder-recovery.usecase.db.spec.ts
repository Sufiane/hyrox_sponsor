import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderRecoveryTokenHash } from '../../../common/bidder-recovery-token-hash';
import type { PrismaService } from '../../../prisma/prisma.service';
import { RedeemBidderRecoveryUsecaseDb } from './redeem-bidder-recovery.usecase.db';

describe('RedeemBidderRecoveryUsecaseDb', () => {
  const hash = 'a'.repeat(64) as BidderRecoveryTokenHash;
  let prisma: DeepMockProxy<PrismaService>;
  let tx: DeepMockProxy<PrismaService>;
  let db: RedeemBidderRecoveryUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    tx = mockDeep<PrismaService>();
    prisma.$transaction.mockImplementation(((callback: (client: unknown) => unknown) => callback(tx)) as never);
    db = new RedeemBidderRecoveryUsecaseDb(prisma);
  });

  describe('consumeAndBumpVersion', () => {
    describe('when no row is consumed', () => {
      beforeEach(() => {
        tx.$queryRaw.mockResolvedValue([] as never);
      });

      it('returns null', async () => {
        expect(await db.consumeAndBumpVersion(hash)).toBeNull();
      });

      it('does not touch the bidder', async () => {
        await db.consumeAndBumpVersion(hash);

        expect(tx.bidder.update).not.toHaveBeenCalled();
      });
    });

    describe('when the row is consumed', () => {
      beforeEach(() => {
        tx.$queryRaw.mockResolvedValue([{ bidder_id: 'bidder-1' }] as never);
        tx.bidder.update.mockResolvedValue({ id: 'bidder-1', tokenVersion: 4 } as never);
      });

      it('increments the token version of the token owner', async () => {
        await db.consumeAndBumpVersion(hash);

        expect(tx.bidder.update).toHaveBeenCalledWith({
          where: { id: 'bidder-1' },
          data: { tokenVersion: { increment: 1 } },
          select: { id: true, tokenVersion: true },
        });
      });

      it('returns the bidder id and the new version', async () => {
        expect(await db.consumeAndBumpVersion(hash)).toEqual({ bidderId: 'bidder-1', tokenVersion: 4 });
      });
    });

    describe('the consume statement', () => {
      it('is one conditional update on hash, unused and unexpired by the database clock', async () => {
        tx.$queryRaw.mockResolvedValue([] as never);

        await db.consumeAndBumpVersion(hash);

        const [strings, ...values] = tx.$queryRaw.mock.calls[0] as unknown as [TemplateStringsArray, ...unknown[]];
        const sql = strings.join('?');
        expect(sql).toContain('UPDATE "bidder_recovery_tokens"');
        expect(sql).toContain('"used_at" = now()');
        expect(sql).toContain('"used_at" IS NULL');
        expect(sql).toContain('"expires_at" > now()');
        expect(sql).toContain('RETURNING "bidder_id"');
        expect(values).toEqual([hash]);
      });
    });
  });
});
