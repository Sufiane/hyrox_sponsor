import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { ReconcileReadinessUsecaseDb } from './reconcile-readiness.usecase.db';

const now = new Date('2026-12-14T12:00:00.000Z');

describe('ReconcileReadinessUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: ReconcileReadinessUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ReconcileReadinessUsecaseDb(prisma);
  });

  describe('findStale', () => {
    describe('when the first page is requested', () => {
      beforeEach(() => {
        prisma.athlete.findMany.mockResolvedValue([
          { id: 'ath-1', stripeConnectAccountId: 'acct_1' },
          { id: 'ath-2', stripeConnectAccountId: 'acct_2' },
        ] as never);
      });

      it('returns branded athlete and account ids', async () => {
        await expect(db.findStale(now, 50, null)).resolves.toEqual([
          { athleteId: 'ath-1', accountId: 'acct_1' },
          { athleteId: 'ath-2', accountId: 'acct_2' },
        ]);
      });

      it('queries stale accounts ordered by id with only the ids selected', async () => {
        await db.findStale(now, 50, null);

        expect(prisma.athlete.findMany).toHaveBeenCalledWith({
          where: {
            stripeConnectAccountId: { not: null },
            OR: [
              { stripeConnectSyncedAt: null },
              {
                stripeConnectSyncedAt: { lt: new Date('2026-12-14T11:05:00.000Z') },
                OR: [{ stripeConnectDetailsSubmitted: false }, { stripeConnectPayoutsEnabled: false }],
              },
              {
                stripeConnectSyncedAt: { lt: new Date('2026-12-13T12:00:00.000Z') },
                raceEntries: { some: { auctions: { some: { outcome: 'PROOF_APPROVED' } } } },
              },
            ],
          },
          orderBy: { id: 'asc' },
          take: 50,
          select: { id: true, stripeConnectAccountId: true },
        });
      });
    });

    describe('when a cursor is given', () => {
      beforeEach(() => {
        prisma.athlete.findMany.mockResolvedValue([]);
      });

      it('pages by id greater than the cursor', async () => {
        await db.findStale(now, 10, athleteId('ath-9'));

        expect(prisma.athlete.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: expect.objectContaining({ id: { gt: 'ath-9' } }),
            take: 10,
          }),
        );
      });
    });

    describe('when a row has no account id', () => {
      beforeEach(() => {
        prisma.athlete.findMany.mockResolvedValue([
          { id: 'ath-1', stripeConnectAccountId: null },
          { id: 'ath-2', stripeConnectAccountId: 'acct_2' },
        ] as never);
      });

      it('skips the row', async () => {
        await expect(db.findStale(now, 50, null)).resolves.toEqual([{ athleteId: 'ath-2', accountId: 'acct_2' }]);
      });
    });
  });
});
