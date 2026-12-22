import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { raceEntryId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { NotifyPreOpenPayoutsUsecaseDb } from './notify-pre-open-payouts.usecase.db';

const now = new Date('2026-12-22T06:00:00Z');
const windowEnd = new Date('2026-12-24T06:00:00Z');
const openAt = new Date('2026-12-23T00:00:00Z');
const unreadyAthlete = {
  isBanned: false,
  emailVerifiedAt: { not: null },
  OR: [
    { stripeConnectAccountId: null },
    { stripeConnectDetailsSubmitted: false },
    { stripeConnectPayoutsEnabled: false },
  ],
};
const openingWindow = { status: 'SCHEDULED', openAt: { gt: now, lte: windowEnd } };
const dueWhere = {
  verificationStatus: 'VERIFIED',
  payoutPreOpenNudgedAt: null,
  athlete: unreadyAthlete,
  auctions: { some: openingWindow },
};
const dueSelect = {
  id: true,
  race: { select: { name: true } },
  athlete: { select: { name: true, email: true } },
  auctions: { where: openingWindow, orderBy: { openAt: 'asc' }, take: 1, select: { openAt: true } },
};

function entryRow(): object {
  return {
    id: 'entry-1',
    race: { name: 'Hyrox London' },
    athlete: { name: 'Alex Runner', email: 'Alex@Example.com' },
    auctions: [{ openAt }],
  };
}

describe('NotifyPreOpenPayoutsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: NotifyPreOpenPayoutsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new NotifyPreOpenPayoutsUsecaseDb(prisma);
  });

  describe('findDue', () => {
    beforeEach(() => {
      prisma.raceEntry.findMany.mockResolvedValue([entryRow()] as never);
    });

    describe('when there is no cursor', () => {
      it('selects unnudged verified entries opening within the lead window', async () => {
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

    describe('when an entry has no auction in the window any more', () => {
      beforeEach(() => {
        prisma.raceEntry.findMany.mockResolvedValue([{ ...entryRow(), auctions: [] }, entryRow()] as never);
      });

      it('skips it and returns the others', async () => {
        const due = await db.findDue(now, null, 100);

        expect(due.map((target) => target.raceEntryId)).toEqual(['entry-1']);
      });
    });

    it('returns branded targets with a normalized email and the opening instant', async () => {
      await expect(db.findDue(now, null, 100)).resolves.toEqual([
        {
          raceEntryId: raceEntryId('entry-1'),
          raceName: 'Hyrox London',
          athlete: { name: 'Alex Runner', email: 'alex@example.com' },
          opensAt: openAt,
        },
      ]);
    });
  });

  describe('claim', () => {
    describe('when the flag is still unset', () => {
      beforeEach(() => {
        prisma.raceEntry.updateMany.mockResolvedValue({ count: 1 });
      });

      it('sets the flag only where it is null and the entry still qualifies', async () => {
        await db.claim(raceEntryId('entry-1'), now);

        expect(prisma.raceEntry.updateMany).toHaveBeenCalledWith({
          where: { id: 'entry-1', ...dueWhere },
          data: { payoutPreOpenNudgedAt: now },
        });
      });

      it('returns true', async () => {
        await expect(db.claim(raceEntryId('entry-1'), now)).resolves.toBe(true);
      });
    });

    describe('when another tick already claimed it', () => {
      beforeEach(() => {
        prisma.raceEntry.updateMany.mockResolvedValue({ count: 0 });
      });

      it('returns false', async () => {
        await expect(db.claim(raceEntryId('entry-1'), now)).resolves.toBe(false);
      });
    });
  });
});
