import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { raceEntryId } from '../../../common/ids';
import { staffId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { StaffBlockedPayoutsUsecaseDb } from './staff-blocked-payouts.usecase.db';

const notReady = [
  { stripeConnectAccountId: null },
  { stripeConnectDetailsSubmitted: false },
  { stripeConnectPayoutsEnabled: false },
];
const anyApproved = {
  status: 'CLOSED',
  outcome: 'PROOF_APPROVED',
  sponsorshipProof: { reviewedAt: { not: null } },
};
const blockedWhere = { athlete: { OR: notReady }, auctions: { some: anyApproved } };
const approvedAt = new Date('2026-12-01T00:00:00Z');
const nudgedAt = new Date('2026-12-10T00:00:00Z');

function row(overrides: object = {}): object {
  return {
    id: 'entry-1',
    payoutRemindersSent: 3,
    payoutLastNudgedAt: nudgedAt,
    payoutLastNudgedBy: 'staff-1',
    race: { name: 'Hyrox London' },
    athlete: {
      id: 'athlete-1',
      name: 'Alex Runner',
      email: 'Alex@Example.com',
      emailVerifiedAt: new Date(),
      isBanned: false,
      stripeConnectAccountId: 'acct_1',
      stripeConnectDetailsSubmitted: true,
      stripeConnectPayoutsEnabled: false,
    },
    auctions: [
      { sponsorshipProof: { reviewedAt: approvedAt }, bids: [{ amountCents: 12_000 }] },
      { sponsorshipProof: null, bids: [{ amountCents: 8_000 }] },
      { sponsorshipProof: null, bids: [] },
    ],
    ...overrides,
  };
}

describe('StaffBlockedPayoutsUsecaseDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: StaffBlockedPayoutsUsecaseDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new StaffBlockedPayoutsUsecaseDb(prisma);
  });

  describe('listBlocked', () => {
    beforeEach(() => {
      prisma.raceEntry.findMany.mockResolvedValue([row()] as never);
    });

    it('queries every blocked entry without a cap, ordered by id', async () => {
      await db.listBlocked();

      expect(prisma.raceEntry.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: blockedWhere, orderBy: { id: 'asc' } }),
      );
      expect(prisma.raceEntry.findMany.mock.calls[0][0]).not.toHaveProperty('take');
    });

    it('maps rows with branded ids, normalized email and approval dates', async () => {
      const rows = await db.listBlocked();

      expect(rows).toEqual([
        {
          raceEntryId: 'entry-1',
          raceName: 'Hyrox London',
          athlete: {
            id: 'athlete-1',
            name: 'Alex Runner',
            email: 'alex@example.com',
            emailVerified: true,
            isBanned: false,
            stripeConnectAccountId: 'acct_1',
            stripeConnectDetailsSubmitted: true,
            stripeConnectPayoutsEnabled: false,
          },
          remindersSent: 3,
          approvedAt: [approvedAt],
          amountAtRiskCents: 20_000,
          lastNudgedAt: nudgedAt,
          lastNudgedBy: 'staff-1',
        },
      ]);
    });
  });

  describe('findBlocked', () => {
    describe('when the entry is blocked', () => {
      it('filters by id and returns the row', async () => {
        prisma.raceEntry.findFirst.mockResolvedValue(row() as never);

        const found = await db.findBlocked(raceEntryId('entry-1'));

        expect(prisma.raceEntry.findFirst).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id: 'entry-1', ...blockedWhere } }),
        );
        expect(found?.raceEntryId).toBe('entry-1');
      });
    });

    describe('when the entry is not blocked', () => {
      it('returns null', async () => {
        prisma.raceEntry.findFirst.mockResolvedValue(null);

        await expect(db.findBlocked(raceEntryId('entry-1'))).resolves.toBeNull();
      });
    });

    describe('when the entry has no previous nudge', () => {
      it('maps the nudge fields to null', async () => {
        prisma.raceEntry.findFirst.mockResolvedValue(
          row({ payoutLastNudgedAt: null, payoutLastNudgedBy: null }) as never,
        );

        const found = await db.findBlocked(raceEntryId('entry-1'));

        expect(found?.lastNudgedAt).toBeNull();
        expect(found?.lastNudgedBy).toBeNull();
      });
    });
  });

  describe('claimNudge', () => {
    describe('when the previous nudge is null', () => {
      it('compares against null and re-checks the blocked predicate', async () => {
        prisma.raceEntry.updateMany.mockResolvedValue({ count: 1 });

        const claimed = await db.claimNudge(raceEntryId('entry-1'), null, nudgedAt, staffId('staff-2'));

        expect(claimed).toBe(true);
        expect(prisma.raceEntry.updateMany).toHaveBeenCalledWith({
          where: {
            id: 'entry-1',
            payoutLastNudgedAt: null,
            athlete: { isBanned: false, emailVerifiedAt: { not: null }, OR: notReady },
            auctions: { some: anyApproved },
          },
          data: { payoutLastNudgedAt: nudgedAt, payoutLastNudgedBy: 'staff-2' },
        });
      });
    });

    describe('when the claim loses', () => {
      it('returns false', async () => {
        prisma.raceEntry.updateMany.mockResolvedValue({ count: 0 });

        await expect(db.claimNudge(raceEntryId('entry-1'), approvedAt, nudgedAt, staffId('staff-2'))).resolves.toBe(
          false,
        );
      });
    });
  });

  describe('revertNudge', () => {
    it('restores the previous values only if our nudge is still the latest', async () => {
      prisma.raceEntry.updateMany.mockResolvedValue({ count: 1 });

      await db.revertNudge(raceEntryId('entry-1'), nudgedAt, { at: approvedAt, by: staffId('staff-1') });

      expect(prisma.raceEntry.updateMany).toHaveBeenCalledWith({
        where: { id: 'entry-1', payoutLastNudgedAt: nudgedAt },
        data: { payoutLastNudgedAt: approvedAt, payoutLastNudgedBy: 'staff-1' },
      });
    });
  });
});
