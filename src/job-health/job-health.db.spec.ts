import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { auctionId } from '../common/ids';
import { NOT_PAYOUT_READY_ATHLETE } from '../connect/not-payout-ready-athlete';
import { heldBeforeOpen } from '../connect/payout-hold-filters';
import type { PrismaService } from '../prisma/prisma.service';
import { JobHealthDb } from './job-health.db';
import { SIGNAL_CODES } from './job-health.signals';

const now = new Date('2026-12-12T12:00:00Z');
const quarterHourAgo = new Date('2026-12-12T11:45:00Z');
const hourAgo = new Date('2026-12-12T11:00:00Z');
const dayAgo = new Date('2026-12-11T12:00:00Z');

describe('JobHealthDb.probeAll', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: JobHealthDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    prisma.auction.count.mockResolvedValue(0);
    prisma.auction.findMany.mockResolvedValue([]);
    db = new JobHealthDb(prisma);
  });

  describe('when probing', () => {
    it('returns one probe per signal code', async () => {
      const result = await db.probeAll(now);

      expect(Object.keys(result).sort()).toEqual([...SIGNAL_CODES].sort());
    });

    it('queries overdue closes by open status and close time', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { status: 'OPEN', closeAt: { lt: quarterHourAgo } },
      });
    });

    it('queries stuck settlements by outcome and close time', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'PAYMENT_PENDING', closeAt: { lt: hourAgo } },
      });
    });

    it('queries high settlement attempts at the threshold', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'PAYMENT_PENDING', settlementAttempts: { gte: 3 } },
      });
    });

    it('queries recent payment failures inside the window', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'PAYMENT_FAILED', updatedAt: { gte: dayAgo } },
      });
    });

    it('queries stuck payouts by outcome and update time', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'PROOF_APPROVED', updatedAt: { lt: dayAgo } },
      });
    });

    it('queries high payout attempts at the threshold', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'PROOF_APPROVED', payoutAttempts: { gte: 3 } },
      });
    });

    it('queries high expiry attempts at the threshold', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: { outcome: 'AWAITING_PROOF', expiryAttempts: { gte: 3 } },
      });
    });

    it('queries overdue expiry for missing or rejected proofs', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: {
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: { lt: hourAgo },
          OR: [{ sponsorshipProof: { is: null } }, { sponsorshipProof: { reviewStatus: 'REJECTED' } }],
        },
      });
    });

    it('queries refund-blocked auctions by pending proof', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: {
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: { lt: now },
          sponsorshipProof: { reviewStatus: 'PENDING' },
        },
      });
    });
  });

  describe('when probing held auctions', () => {
    it('queries scheduled auctions past open for unready athletes, held beyond the threshold', async () => {
      await db.probeAll(now);

      expect(prisma.auction.count).toHaveBeenCalledWith({
        where: {
          AND: [heldBeforeOpen(now), { openAt: { lt: dayAgo } }],
          raceEntry: {
            verificationStatus: 'VERIFIED',
            athlete: { isBanned: false, OR: [...NOT_PAYOUT_READY_ATHLETE] },
          },
        },
      });
    });

    it('samples oldest first by open time', async () => {
      await db.probeAll(now);

      expect(prisma.auction.findMany).toHaveBeenCalledWith(expect.objectContaining({ orderBy: { openAt: 'asc' } }));
    });
  });

  describe('when held auctions match', () => {
    beforeEach(() => {
      prisma.auction.count.mockResolvedValue(2);
      prisma.auction.findMany.mockResolvedValue([
        { id: 'h1', closeAt: now, updatedAt: now, proofDeadlineAt: null, openAt: dayAgo },
      ] as never);
    });

    it('uses the open time as the age reference', async () => {
      const result = await db.probeAll(now);

      expect(result.auction_held_payout_gate).toEqual({
        count: 2,
        sample: [{ auctionId: auctionId('h1'), since: dayAgo }],
      });
    });
  });

  describe('when rows match', () => {
    beforeEach(() => {
      prisma.auction.count.mockResolvedValue(9);
      prisma.auction.findMany.mockResolvedValue([
        { id: 'a1', closeAt: hourAgo, updatedAt: now, proofDeadlineAt: null },
      ] as never);
    });

    it('returns the full count and a sample capped at five, oldest first', async () => {
      const result = await db.probeAll(now);

      expect(result.settlement_stuck).toEqual({
        count: 9,
        sample: [{ auctionId: auctionId('a1'), since: hourAgo }],
      });
      expect(prisma.auction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ take: 5, orderBy: { closeAt: 'asc' } }),
      );
    });
  });
});
