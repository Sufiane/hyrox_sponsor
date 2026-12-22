import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { raceEntryId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { NotifyHeldAuctionsUsecaseDb } from './notify-held-auctions.usecase.db';

const now = new Date('2026-12-22T06:00:00Z');
const heldAthlete = {
  isBanned: false,
  emailVerifiedAt: { not: null },
  OR: [
    { stripeConnectAccountId: null },
    { stripeConnectDetailsSubmitted: false },
    { stripeConnectPayoutsEnabled: false },
  ],
};
const heldWhere = {
  verificationStatus: 'VERIFIED',
  payoutHoldNotifiedAt: null,
  athlete: heldAthlete,
  auctions: { some: { status: 'SCHEDULED', openAt: { lte: now }, closeAt: { gt: now } } },
};
const heldSelect = {
  id: true,
  race: { select: { name: true } },
  athlete: { select: { name: true, email: true } },
};

function entryRow(): object {
  return {
    id: 'entry-1',
    race: { name: 'Hyrox London' },
    athlete: { name: 'Alex Runner', email: 'Alex@Example.com' },
  };
}

describe('NotifyHeldAuctionsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: NotifyHeldAuctionsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new NotifyHeldAuctionsUsecaseDb(prisma);
  });

  describe('findHeld', () => {
    beforeEach(() => {
      prisma.raceEntry.findMany.mockResolvedValue([entryRow()] as never);
    });

    describe('when there is no cursor', () => {
      it('selects unnotified verified entries held by the payout gate', async () => {
        await db.findHeld(now, null, 100);

        expect(prisma.raceEntry.findMany).toHaveBeenCalledWith({
          where: heldWhere,
          select: heldSelect,
          orderBy: { id: 'asc' },
          take: 100,
        });
      });
    });

    describe('when paging after an id', () => {
      it('selects ids strictly after it', async () => {
        await db.findHeld(now, raceEntryId('entry-0'), 100);

        expect(prisma.raceEntry.findMany).toHaveBeenCalledWith({
          where: { ...heldWhere, id: { gt: 'entry-0' } },
          select: heldSelect,
          orderBy: { id: 'asc' },
          take: 100,
        });
      });
    });

    it('returns branded targets with a normalized email', async () => {
      await expect(db.findHeld(now, null, 100)).resolves.toEqual([
        {
          raceEntryId: raceEntryId('entry-1'),
          raceName: 'Hyrox London',
          athlete: { name: 'Alex Runner', email: 'alex@example.com' },
        },
      ]);
    });
  });

  describe('claim', () => {
    describe('when the flag is still unset', () => {
      beforeEach(() => {
        prisma.raceEntry.updateMany.mockResolvedValue({ count: 1 });
      });

      it('sets the flag only where it is null and the entry is still held', async () => {
        await db.claim(raceEntryId('entry-1'), now);

        expect(prisma.raceEntry.updateMany).toHaveBeenCalledWith({
          where: { id: 'entry-1', verificationStatus: 'VERIFIED', payoutHoldNotifiedAt: null, athlete: heldAthlete },
          data: { payoutHoldNotifiedAt: now },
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
