import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { Notifier } from '../../../notifications/notifier';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createAthlete, createAuction, createRaceEntry } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { BlockedPayoutsNotifier } from './blocked-payouts-notifier';
import { NotifyBlockedPayoutsUsecase } from './notify-blocked-payouts.usecase';
import { NotifyBlockedPayoutsUsecaseDb } from './notify-blocked-payouts.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const DAY = 86_400_000;

describe.skipIf(!reachable)('payout reminder tick (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let notifier: DeepMockProxy<Notifier>;
  let usecase: NotifyBlockedPayoutsUsecase;
  let athleteIdentifier: string;
  let raceEntryIdentifier: string;
  let auctionIdentifier: string;
  let approvedAt: Date;

  function at(days: number): Date {
    return new Date(approvedAt.getTime() + days * DAY);
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    await prisma.sponsorshipProof.deleteMany();
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.athlete.deleteMany();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const config = {
      get: vi.fn().mockReturnValue('http://localhost:5173'),
    } as unknown as ConfigService<EnvironmentVariables, true>;

    usecase = new NotifyBlockedPayoutsUsecase(
      new NotifyBlockedPayoutsUsecaseDb(prisma),
      new BlockedPayoutsNotifier(notifier, config),
    );
    approvedAt = new Date();
    const athlete = await createAthlete(prisma, { emailVerifiedAt: new Date() });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const auction = await createAuction(prisma, {
      raceEntryId: entry.id,
      status: 'CLOSED',
      outcome: 'PROOF_APPROVED',
    });

    await prisma.sponsorshipProof.create({
      data: {
        auctionId: auction.id,
        mediaKey: `sponsorship-proofs/${randomUUID()}/proof.mp4`,
        mediaKind: 'VIDEO',
        contentType: 'video/mp4',
        sizeBytes: 52_428_800,
        reviewStatus: 'APPROVED',
        reviewedAt: approvedAt,
      },
    });
    athleteIdentifier = athlete.id;
    raceEntryIdentifier = entry.id;
    auctionIdentifier = auction.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  async function counter(): Promise<number | undefined> {
    const entry = await prisma.raceEntry.findUnique({ where: { id: raceEntryIdentifier } });

    return entry?.payoutRemindersSent;
  }

  describe('when the approval is one day old', () => {
    it('sends the first reminder', async () => {
      await expect(usecase.execute(at(1))).resolves.toBe(1);

      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'payout_setup_reminder',
          idempotencyKey: `${raceEntryIdentifier}:payout_setup_reminder:1`,
        }),
      );
    });

    describe('when the tick runs again the same day', () => {
      it('sends nothing more', async () => {
        await usecase.execute(at(1));
        notifier.send.mockClear();

        await expect(usecase.execute(at(1))).resolves.toBe(0);

        expect(notifier.send).not.toHaveBeenCalled();
      });
    });
  });

  describe('when the approval is less than a day old', () => {
    it('sends nothing', async () => {
      await expect(usecase.execute(at(0.5))).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when day 8 is reached after the first reminder', () => {
    it('sends the second reminder and sets the counter to 2', async () => {
      await usecase.execute(at(1));
      notifier.send.mockClear();

      await expect(usecase.execute(at(8))).resolves.toBe(1);

      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({ idempotencyKey: `${raceEntryIdentifier}:payout_setup_reminder:2` }),
      );
      await expect(counter()).resolves.toBe(2);
    });
  });

  describe('when the athlete becomes payout-ready', () => {
    beforeEach(async () => {
      await prisma.athlete.update({
        where: { id: athleteIdentifier },
        data: {
          stripeConnectAccountId: 'acct_ready',
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        },
      });
    });

    it('sends nothing', async () => {
      await expect(usecase.execute(at(1))).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when the auction was paid out', () => {
    beforeEach(async () => {
      await prisma.auction.update({ where: { id: auctionIdentifier }, data: { outcome: 'COMPLETED' } });
    });

    it('sends nothing', async () => {
      await expect(usecase.execute(at(1))).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when the athlete is banned', () => {
    beforeEach(async () => {
      await prisma.athlete.update({ where: { id: athleteIdentifier }, data: { isBanned: true } });
    });

    it('sends nothing', async () => {
      await expect(usecase.execute(at(1))).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });

  describe('when the notifier throws', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValue(new Error('smtp down'));
    });

    it('does not crash, reports zero and still advances the counter', async () => {
      await expect(usecase.execute(at(1))).resolves.toBe(0);

      await expect(counter()).resolves.toBe(1);
    });
  });

  describe('when the athlete verifies email late', () => {
    beforeEach(async () => {
      await prisma.athlete.update({ where: { id: athleteIdentifier }, data: { emailVerifiedAt: null } });
    });

    it('sends one catch-up email for the elapsed slot', async () => {
      await expect(usecase.execute(at(9))).resolves.toBe(0);
      await prisma.athlete.update({ where: { id: athleteIdentifier }, data: { emailVerifiedAt: new Date() } });

      await expect(usecase.execute(at(9))).resolves.toBe(1);

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({ idempotencyKey: `${raceEntryIdentifier}:payout_setup_reminder:2` }),
      );
    });
  });
});
