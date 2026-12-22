import { randomUUID } from 'node:crypto';
import type { Auction, Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete, createAuction, createPayoutReadyAthlete, createRaceEntry } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { JobHealthDb } from './job-health.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const MINUTE_MILLIS = 60_000;
const HOUR_MILLIS = 3_600_000;
const now = new Date('2026-12-12T12:00:00Z');

function ago(millis: number): Date {
  return new Date(now.getTime() - millis);
}

describe.skipIf(!reachable)('JobHealthDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: JobHealthDb;

  async function seed(overrides: Partial<Prisma.AuctionUncheckedCreateInput>): Promise<Auction> {
    const raceEntry = await createRaceEntry(prisma);

    return createAuction(prisma, { raceEntryId: raceEntry.id, ...overrides });
  }

  async function seedProof(auctionId: string, reviewStatus: 'PENDING' | 'APPROVED' | 'REJECTED'): Promise<void> {
    await prisma.sponsorshipProof.create({
      data: {
        auctionId,
        mediaKey: `sponsorship-proofs/${randomUUID()}/proof.mp4`,
        mediaKind: 'VIDEO',
        contentType: 'video/mp4',
        sizeBytes: 52_428_800,
        reviewStatus,
        ...(reviewStatus === 'REJECTED' ? { rejectionReason: 'not compliant' } : {}),
      },
    });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new JobHealthDb(prisma);
  });

  beforeEach(async () => {
    await prisma.dispute.deleteMany();
    await prisma.sponsorshipProof.deleteMany();
    await prisma.strike.deleteMany();
    await prisma.escrowTransaction.deleteMany();
    await prisma.raceResult.deleteMany();
    await prisma.bid.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.zoneFloorPrice.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.emailVerificationToken.deleteMany();
    await prisma.race.deleteMany();
    await prisma.athlete.deleteMany();
    await prisma.bidder.deleteMany();
    await prisma.stripeWebhookEvent.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when no auction is unhealthy', () => {
    it('counts nothing for any signal', async () => {
      await seed({ status: 'OPEN', closeAt: ago(-HOUR_MILLIS) });

      const result = await db.probeAll(now);

      expect(Object.values(result).map((probe) => probe.count)).toEqual(Array(10).fill(0));
    });
  });

  describe('auction_close_overdue', () => {
    describe('when an OPEN auction closed 16 minutes ago', () => {
      it('counts it', async () => {
        const auction = await seed({ status: 'OPEN', closeAt: ago(16 * MINUTE_MILLIS) });

        const result = await db.probeAll(now);

        expect(result.auction_close_overdue.count).toBe(1);
        expect(result.auction_close_overdue.sample.map((sample) => sample.auctionId)).toEqual([auction.id]);
      });
    });

    describe('when an OPEN auction closed 14 minutes ago', () => {
      it('does not count it', async () => {
        await seed({ status: 'OPEN', closeAt: ago(14 * MINUTE_MILLIS) });

        expect((await db.probeAll(now)).auction_close_overdue.count).toBe(0);
      });
    });

    describe('when a CLOSED auction closed long ago', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', closeAt: ago(5 * HOUR_MILLIS) });

        expect((await db.probeAll(now)).auction_close_overdue.count).toBe(0);
      });
    });
  });

  describe('settlement_stuck', () => {
    describe('when a PAYMENT_PENDING auction closed 61 minutes ago', () => {
      it('counts it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PAYMENT_PENDING', closeAt: ago(61 * MINUTE_MILLIS) });

        expect((await db.probeAll(now)).settlement_stuck.count).toBe(1);
      });
    });

    describe('when a PAYMENT_PENDING auction closed 59 minutes ago', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PAYMENT_PENDING', closeAt: ago(59 * MINUTE_MILLIS) });

        expect((await db.probeAll(now)).settlement_stuck.count).toBe(0);
      });
    });
  });

  describe('settlement_attempts_high', () => {
    describe('when a PAYMENT_PENDING auction has 3 attempts', () => {
      it('counts it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PAYMENT_PENDING', settlementAttempts: 3 });

        expect((await db.probeAll(now)).settlement_attempts_high.count).toBe(1);
      });
    });

    describe('when a PAYMENT_PENDING auction has 2 attempts', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PAYMENT_PENDING', settlementAttempts: 2 });

        expect((await db.probeAll(now)).settlement_attempts_high.count).toBe(0);
      });
    });
  });

  describe('payment_failed_recent', () => {
    describe('when a PAYMENT_FAILED auction updated 23 hours ago', () => {
      it('counts it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PAYMENT_FAILED', updatedAt: ago(23 * HOUR_MILLIS) });

        expect((await db.probeAll(now)).payment_failed_recent.count).toBe(1);
      });
    });

    describe('when a PAYMENT_FAILED auction updated 25 hours ago', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PAYMENT_FAILED', updatedAt: ago(25 * HOUR_MILLIS) });

        expect((await db.probeAll(now)).payment_failed_recent.count).toBe(0);
      });
    });
  });

  describe('payout_stuck', () => {
    describe('when a PROOF_APPROVED auction updated 25 hours ago', () => {
      it('counts it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PROOF_APPROVED', updatedAt: ago(25 * HOUR_MILLIS) });

        expect((await db.probeAll(now)).payout_stuck.count).toBe(1);
      });
    });

    describe('when a PROOF_APPROVED auction updated 23 hours ago', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PROOF_APPROVED', updatedAt: ago(23 * HOUR_MILLIS) });

        expect((await db.probeAll(now)).payout_stuck.count).toBe(0);
      });
    });
  });

  describe('payout_attempts_high', () => {
    describe('when a PROOF_APPROVED auction has 3 attempts', () => {
      it('counts it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PROOF_APPROVED', payoutAttempts: 3 });

        expect((await db.probeAll(now)).payout_attempts_high.count).toBe(1);
      });
    });

    describe('when a PROOF_APPROVED auction has 2 attempts', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', outcome: 'PROOF_APPROVED', payoutAttempts: 2 });

        expect((await db.probeAll(now)).payout_attempts_high.count).toBe(0);
      });
    });
  });

  describe('expiry_attempts_high', () => {
    describe('when an AWAITING_PROOF auction has 3 attempts', () => {
      it('counts it', async () => {
        await seed({ status: 'CLOSED', outcome: 'AWAITING_PROOF', expiryAttempts: 3 });

        expect((await db.probeAll(now)).expiry_attempts_high.count).toBe(1);
      });
    });

    describe('when an AWAITING_PROOF auction has 2 attempts', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', outcome: 'AWAITING_PROOF', expiryAttempts: 2 });

        expect((await db.probeAll(now)).expiry_attempts_high.count).toBe(0);
      });
    });
  });

  describe('expiry_overdue', () => {
    describe('when the deadline passed 61 minutes ago with no proof', () => {
      it('counts it', async () => {
        await seed({ status: 'CLOSED', outcome: 'AWAITING_PROOF', proofDeadlineAt: ago(61 * MINUTE_MILLIS) });

        expect((await db.probeAll(now)).expiry_overdue.count).toBe(1);
      });
    });

    describe('when the deadline passed 59 minutes ago with no proof', () => {
      it('does not count it', async () => {
        await seed({ status: 'CLOSED', outcome: 'AWAITING_PROOF', proofDeadlineAt: ago(59 * MINUTE_MILLIS) });

        expect((await db.probeAll(now)).expiry_overdue.count).toBe(0);
      });
    });

    describe('when the deadline passed 61 minutes ago with a REJECTED proof', () => {
      it('counts it', async () => {
        const auction = await seed({
          status: 'CLOSED',
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: ago(61 * MINUTE_MILLIS),
        });
        await seedProof(auction.id, 'REJECTED');

        expect((await db.probeAll(now)).expiry_overdue.count).toBe(1);
      });
    });

    describe('when the deadline passed 61 minutes ago with a PENDING proof', () => {
      it('does not count it', async () => {
        const auction = await seed({
          status: 'CLOSED',
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: ago(61 * MINUTE_MILLIS),
        });
        await seedProof(auction.id, 'PENDING');

        expect((await db.probeAll(now)).expiry_overdue.count).toBe(0);
      });
    });

    describe('when the deadline passed 61 minutes ago with an APPROVED proof', () => {
      it('does not count it', async () => {
        const auction = await seed({
          status: 'CLOSED',
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: ago(61 * MINUTE_MILLIS),
        });
        await seedProof(auction.id, 'APPROVED');

        expect((await db.probeAll(now)).expiry_overdue.count).toBe(0);
      });
    });
  });

  describe('refund_blocked_pending_proof', () => {
    describe('when the deadline passed with a PENDING proof', () => {
      it('counts it', async () => {
        const auction = await seed({
          status: 'CLOSED',
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: ago(MINUTE_MILLIS),
        });
        await seedProof(auction.id, 'PENDING');

        expect((await db.probeAll(now)).refund_blocked_pending_proof.count).toBe(1);
      });
    });

    describe('when the deadline is still in the future with a PENDING proof', () => {
      it('does not count it', async () => {
        const auction = await seed({
          status: 'CLOSED',
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: ago(-MINUTE_MILLIS),
        });
        await seedProof(auction.id, 'PENDING');

        expect((await db.probeAll(now)).refund_blocked_pending_proof.count).toBe(0);
      });
    });

    describe('when the deadline passed with a REJECTED proof', () => {
      it('does not count it', async () => {
        const auction = await seed({
          status: 'CLOSED',
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: ago(MINUTE_MILLIS),
        });
        await seedProof(auction.id, 'REJECTED');

        expect((await db.probeAll(now)).refund_blocked_pending_proof.count).toBe(0);
      });
    });
  });

  describe('auction_held_payout_gate', () => {
    const seedHeld = async (
      auctionOverrides: Partial<Prisma.AuctionUncheckedCreateInput> = {},
      entryOverrides: Partial<Prisma.RaceEntryUncheckedCreateInput> = {},
      athleteId?: string,
    ): Promise<Auction> => {
      const resolvedAthleteId = athleteId ?? (await createAthlete(prisma)).id;
      const raceEntry = await createRaceEntry(prisma, { athleteId: resolvedAthleteId, ...entryOverrides });

      return createAuction(prisma, {
        raceEntryId: raceEntry.id,
        status: 'SCHEDULED',
        openAt: ago(25 * HOUR_MILLIS),
        closeAt: ago(-HOUR_MILLIS),
        ...auctionOverrides,
      });
    };

    describe('when a SCHEDULED auction of an unready athlete is 25 hours past open', () => {
      it('counts it with the open time as reference', async () => {
        const auction = await seedHeld();

        const probe = (await db.probeAll(now)).auction_held_payout_gate;

        expect(probe.count).toBe(1);
        expect(probe.sample).toEqual([{ auctionId: auction.id, since: ago(25 * HOUR_MILLIS) }]);
      });
    });

    describe('when the auction is 23 hours past open', () => {
      it('does not count it', async () => {
        await seedHeld({ openAt: ago(23 * HOUR_MILLIS) });

        expect((await db.probeAll(now)).auction_held_payout_gate.count).toBe(0);
      });
    });

    describe('when the athlete is payout-ready', () => {
      it('does not count it', async () => {
        const athlete = await createPayoutReadyAthlete(prisma);
        await seedHeld({}, {}, athlete.id);

        expect((await db.probeAll(now)).auction_held_payout_gate.count).toBe(0);
      });
    });

    describe('when the athlete is banned', () => {
      it('does not count it', async () => {
        const athlete = await createAthlete(prisma, { isBanned: true });
        await seedHeld({}, {}, athlete.id);

        expect((await db.probeAll(now)).auction_held_payout_gate.count).toBe(0);
      });
    });

    describe('when the race entry is not VERIFIED', () => {
      it('does not count it', async () => {
        await seedHeld({}, { verificationStatus: 'PENDING' });

        expect((await db.probeAll(now)).auction_held_payout_gate.count).toBe(0);
      });
    });

    describe('when the auction already opened', () => {
      it('does not count it', async () => {
        await seedHeld({ status: 'OPEN' });

        expect((await db.probeAll(now)).auction_held_payout_gate.count).toBe(0);
      });
    });

    describe('when the auction close time has passed', () => {
      it('does not count it', async () => {
        await seedHeld({ closeAt: ago(MINUTE_MILLIS) });

        expect((await db.probeAll(now)).auction_held_payout_gate.count).toBe(0);
      });
    });
  });

  describe('when more than five auctions match', () => {
    it('returns the full count and the five oldest as sample', async () => {
      for (let i = 1; i <= 7; i += 1) {
        await seed({ status: 'OPEN', closeAt: ago((20 + i) * MINUTE_MILLIS) });
      }

      const probe = (await db.probeAll(now)).auction_close_overdue;

      expect(probe.count).toBe(7);
      expect(probe.sample).toHaveLength(5);
      expect(probe.sample[0]?.since).toEqual(ago(27 * MINUTE_MILLIS));
    });
  });
});
