import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId as toAthleteId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { approvedAwaitingPayout, heldBeforeOpen } from '../../payout-hold-filters';
import { ListPayoutHoldsUsecaseDb } from './list-payout-holds.usecase.db';

const athleteId = toAthleteId('athlete-1');
const now = new Date('2026-12-22T10:00:00.000Z');

describe('ListPayoutHoldsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: ListPayoutHoldsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new ListPayoutHoldsUsecaseDb(prisma);
  });

  describe('loadReadiness', () => {
    describe('when the athlete exists', () => {
      it('returns the three readiness columns with a branded account id', async () => {
        prisma.athlete.findUnique.mockResolvedValue({
          stripeConnectAccountId: 'acct_1',
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: false,
        } as never);

        await expect(db.loadReadiness(athleteId)).resolves.toEqual({
          stripeConnectAccountId: 'acct_1',
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: false,
        });
        expect(prisma.athlete.findUnique).toHaveBeenCalledWith({
          where: { id: athleteId },
          select: {
            stripeConnectAccountId: true,
            stripeConnectDetailsSubmitted: true,
            stripeConnectPayoutsEnabled: true,
          },
        });
      });
    });

    describe('when the athlete has no Connect account', () => {
      it('returns a null account id', async () => {
        prisma.athlete.findUnique.mockResolvedValue({
          stripeConnectAccountId: null,
          stripeConnectDetailsSubmitted: false,
          stripeConnectPayoutsEnabled: false,
        } as never);

        await expect(db.loadReadiness(athleteId)).resolves.toMatchObject({ stripeConnectAccountId: null });
      });
    });

    describe('when the athlete does not exist', () => {
      it('returns null', async () => {
        prisma.athlete.findUnique.mockResolvedValue(null);

        await expect(db.loadReadiness(athleteId)).resolves.toBeNull();
      });
    });
  });

  describe('findHeldEntries', () => {
    const heldFilter = { OR: [heldBeforeOpen(now), approvedAwaitingPayout()] };

    beforeEach(() => {
      prisma.raceEntry.findMany.mockResolvedValue([
        {
          id: 'entry-1',
          raceDate: new Date('2027-02-01T09:00:00.000Z'),
          race: { name: 'Hyrox London' },
          auctions: [
            {
              status: 'CLOSED',
              outcome: 'PROOF_APPROVED',
              openAt: new Date('2026-12-01T00:00:00.000Z'),
              closeAt: new Date('2026-12-10T00:00:00.000Z'),
              sponsorshipProof: { reviewedAt: new Date('2026-12-15T00:00:00.000Z') },
            },
            {
              status: 'SCHEDULED',
              outcome: null,
              openAt: new Date('2026-12-20T00:00:00.000Z'),
              closeAt: new Date('2026-12-28T00:00:00.000Z'),
              sponsorshipProof: null,
            },
          ],
        },
      ] as never);
    });

    it('queries the athlete entries with a held auction and a not ready, not banned athlete', async () => {
      await db.findHeldEntries(athleteId, now);

      expect(prisma.raceEntry.findMany).toHaveBeenCalledWith({
        where: {
          athleteId,
          athlete: {
            isBanned: false,
            OR: [
              { stripeConnectAccountId: null },
              { stripeConnectDetailsSubmitted: false },
              { stripeConnectPayoutsEnabled: false },
            ],
          },
          auctions: { some: heldFilter },
        },
        select: {
          id: true,
          raceDate: true,
          race: { select: { name: true } },
          auctions: {
            where: heldFilter,
            select: {
              status: true,
              outcome: true,
              openAt: true,
              closeAt: true,
              sponsorshipProof: { select: { reviewedAt: true } },
            },
          },
        },
        orderBy: { id: 'asc' },
      });
    });

    it('maps rows with a branded entry id and a flat reviewed date', async () => {
      await expect(db.findHeldEntries(athleteId, now)).resolves.toEqual([
        {
          raceEntryId: 'entry-1',
          raceName: 'Hyrox London',
          raceDate: new Date('2027-02-01T09:00:00.000Z'),
          auctions: [
            {
              status: 'CLOSED',
              outcome: 'PROOF_APPROVED',
              openAt: new Date('2026-12-01T00:00:00.000Z'),
              closeAt: new Date('2026-12-10T00:00:00.000Z'),
              reviewedAt: new Date('2026-12-15T00:00:00.000Z'),
            },
            {
              status: 'SCHEDULED',
              outcome: null,
              openAt: new Date('2026-12-20T00:00:00.000Z'),
              closeAt: new Date('2026-12-28T00:00:00.000Z'),
              reviewedAt: null,
            },
          ],
        },
      ]);
    });
  });
});
