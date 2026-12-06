import { randomUUID } from 'node:crypto';
import type { DisputeId } from '../common/ids';
import { createAuction, createBidder } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { DisputeDb } from './dispute.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);

describe.skipIf(!reachable)('DisputeDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let db: DisputeDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    db = new DisputeDb(database.prisma);
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function openDispute(status: 'OPEN' | 'ARBITRATION' | 'RESOLVED_REFUND' = 'OPEN'): Promise<DisputeId> {
    const auction = await createAuction(database.prisma, { outcome: 'DISPUTED', status: 'CLOSED' });
    const bidder = await createBidder(database.prisma);
    const bid = await database.prisma.bid.create({
      data: { auctionId: auction.id, bidderId: bidder.id, amountCents: 15_000, status: 'WON' },
    });

    await database.prisma.escrowTransaction.create({
      data: {
        bidId: bid.id,
        stripePaymentIntentId: `pi_${auction.id}`,
        type: 'CAPTURED',
        amountCents: 15_000,
      },
    });

    const dispute = await database.prisma.dispute.create({
      data: { auctionId: auction.id, raisedBy: bidder.id, reason: 'no sponsorship', status },
    });

    return dispute.id as DisputeId;
  }

  describe('listAwaitingArbitration and countAwaitingArbitration', () => {
    const SECOND_MS = 1000;
    let oldest: DisputeId;
    let newest: DisputeId;
    let resolved: DisputeId;

    beforeAll(async () => {
      const base = Date.now() - 600 * SECOND_MS;

      oldest = await openDispute('OPEN');
      newest = await openDispute('ARBITRATION');
      resolved = await openDispute('RESOLVED_REFUND');

      await database.prisma.dispute.update({ where: { id: oldest }, data: { createdAt: new Date(base) } });
      await database.prisma.dispute.update({
        where: { id: newest },
        data: { createdAt: new Date(base + 60 * SECOND_MS) },
      });
      await database.prisma.dispute.update({ where: { id: resolved }, data: { createdAt: new Date(base) } });
    });

    it('lists open and arbitrating disputes oldest first', async () => {
      const items = await db.listAwaitingArbitration(1_000);
      const ids = items.map((item) => item.disputeId);

      expect(ids.indexOf(oldest)).toBeLessThan(ids.indexOf(newest));
      expect(ids).not.toContain(resolved);
    });

    it('includes the athlete and the won bid amount', async () => {
      const items = await db.listAwaitingArbitration(1_000);
      const item = items.find((entry) => entry.disputeId === oldest);

      expect(item).toMatchObject({ athleteName: expect.any(String), zone: 'LEFT_PEC', wonBidAmountCents: 15_000 });
    });

    it('caps the list while the count stays total', async () => {
      const items = await db.listAwaitingArbitration(1);

      expect(items).toHaveLength(1);
      await expect(db.countAwaitingArbitration()).resolves.toBeGreaterThan(1);
    });
  });

  describe('findDetail', () => {
    describe('when the auction has no proof', () => {
      it('returns a null proof with the escrow', async () => {
        const id = await openDispute();

        const found = await db.findDetail(id);

        expect(found?.proof).toBeNull();
        expect(found?.escrow).toEqual({
          stripePaymentIntentId: expect.stringMatching(/^pi_/),
          capturedAmountCents: 15_000,
        });
        expect(found?.auction.outcome).toBe('DISPUTED');
        expect(found?.auction.wonBidAmountCents).toBe(15_000);
      });
    });

    describe('when the auction has an approved proof', () => {
      it('returns the approved proof', async () => {
        const id = await openDispute();
        const auctionId = (await database.prisma.dispute.findUniqueOrThrow({ where: { id } })).auctionId;

        await database.prisma.sponsorshipProof.create({
          data: {
            auctionId,
            mediaKey: `sponsorship-proofs/${auctionId}/${randomUUID()}.jpg`,
            mediaKind: 'PHOTO',
            contentType: 'image/jpeg',
            sizeBytes: 10,
            reviewStatus: 'APPROVED',
            reviewedBy: 'staff-1',
            reviewedAt: new Date(),
          },
        });

        const found = await db.findDetail(id);

        expect(found?.proof).toMatchObject({ reviewStatus: 'APPROVED', reviewedBy: 'staff-1' });
      });
    });
  });

  describe('claim', () => {
    describe('when the dispute is open', () => {
      it('flips it to ARBITRATION', async () => {
        const id = await openDispute('OPEN');

        await expect(db.claim(id)).resolves.toBe(true);

        const stored = await database.prisma.dispute.findUniqueOrThrow({ where: { id } });

        expect(stored.status).toBe('ARBITRATION');
      });
    });

    describe('when the dispute is already arbitrating', () => {
      it('returns false so the service can no-op', async () => {
        const id = await openDispute('ARBITRATION');

        await expect(db.claim(id)).resolves.toBe(false);

        const stored = await database.prisma.dispute.findUniqueOrThrow({ where: { id } });

        expect(stored.status).toBe('ARBITRATION');
      });
    });

    describe('when the dispute is resolved', () => {
      it('returns false and leaves the status alone', async () => {
        const id = await openDispute('RESOLVED_REFUND');

        await expect(db.claim(id)).resolves.toBe(false);

        const stored = await database.prisma.dispute.findUniqueOrThrow({ where: { id } });

        expect(stored.status).toBe('RESOLVED_REFUND');
      });
    });
  });
});
