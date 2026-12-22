import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { raceEntryId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { NotifyBlockedPayoutsUsecaseDb } from './notify-blocked-payouts.usecase.db';

const DAY = 86_400_000;
const now = new Date('2026-12-22T06:00:00Z');
const blockedAthlete = {
  isBanned: false,
  emailVerifiedAt: { not: null },
  OR: [
    { stripeConnectAccountId: null },
    { stripeConnectDetailsSubmitted: false },
    { stripeConnectPayoutsEnabled: false },
  ],
};

function approvedBefore(offset: number): object {
  return {
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    sponsorshipProof: { reviewedAt: { lte: new Date(now.getTime() - offset) } },
  };
}

const anyApproved = {
  status: 'CLOSED',
  outcome: 'PROOF_APPROVED',
  sponsorshipProof: { reviewedAt: { not: null } },
};
const dueWhere = {
  athlete: blockedAthlete,
  OR: [
    { payoutRemindersSent: 0, auctions: { some: approvedBefore(DAY) } },
    { payoutRemindersSent: 1, auctions: { some: approvedBefore(7 * DAY) } },
    { payoutRemindersSent: 2, auctions: { some: approvedBefore(30 * DAY) } },
  ],
};
const dueSelect = {
  id: true,
  payoutRemindersSent: true,
  race: { select: { name: true } },
  athlete: { select: { name: true, email: true } },
  auctions: { where: anyApproved, select: { sponsorshipProof: { select: { reviewedAt: true } } } },
};

function entryRow(): object {
  return {
    id: 'entry-1',
    payoutRemindersSent: 1,
    race: { name: 'Hyrox London' },
    athlete: { name: 'Alex Runner', email: 'Alex@Example.com' },
    auctions: [
      { sponsorshipProof: { reviewedAt: new Date('2026-12-02T00:00:00Z') } },
      { sponsorshipProof: { reviewedAt: new Date('2026-12-01T00:00:00Z') } },
    ],
  };
}

describe('NotifyBlockedPayoutsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: NotifyBlockedPayoutsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new NotifyBlockedPayoutsUsecaseDb(prisma);
  });

  describe('findDue', () => {
    beforeEach(() => {
      prisma.raceEntry.findMany.mockResolvedValue([entryRow()] as never);
    });

    describe('when there is no cursor', () => {
      it('selects blocked entries with a due slot', async () => {
        await db.findDue(now, null, 100);

        expect(prisma.raceEntry.findMany).toHaveBeenCalledWith({
          where: dueWhere,
          select: dueSelect,
          orderBy: { id: 'asc' },
          take: 100,
        });
      });
    });

    describe('when paging after an id', () => {
      it('selects ids strictly after it', async () => {
        await db.findDue(now, raceEntryId('entry-0'), 100);

        expect(prisma.raceEntry.findMany).toHaveBeenCalledWith({
          where: { ...dueWhere, id: { gt: 'entry-0' } },
          select: dueSelect,
          orderBy: { id: 'asc' },
          take: 100,
        });
      });
    });

    it('returns branded targets with every approval date and the count', async () => {
      await expect(db.findDue(now, null, 100)).resolves.toEqual([
        {
          raceEntryId: raceEntryId('entry-1'),
          raceName: 'Hyrox London',
          athlete: { name: 'Alex Runner', email: 'alex@example.com' },
          sent: 1,
          approvedAt: [new Date('2026-12-02T00:00:00Z'), new Date('2026-12-01T00:00:00Z')],
          waitingCount: 2,
        },
      ]);
    });
  });

  describe('claim', () => {
    describe('when the counter still holds the expected value', () => {
      beforeEach(() => {
        prisma.raceEntry.updateMany.mockResolvedValue({ count: 1 });
      });

      it('moves the counter only while the entry is still blocked', async () => {
        await db.claim(raceEntryId('entry-1'), 0, 2);

        expect(prisma.raceEntry.updateMany).toHaveBeenCalledWith({
          where: {
            id: 'entry-1',
            payoutRemindersSent: 0,
            athlete: blockedAthlete,
            auctions: { some: anyApproved },
          },
          data: { payoutRemindersSent: 2 },
        });
      });

      it('returns true', async () => {
        await expect(db.claim(raceEntryId('entry-1'), 0, 2)).resolves.toBe(true);
      });
    });

    describe('when another tick already claimed it', () => {
      beforeEach(() => {
        prisma.raceEntry.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.claim(raceEntryId('entry-1'), 0, 2)).resolves.toBe(false);
      });
    });
  });
});
