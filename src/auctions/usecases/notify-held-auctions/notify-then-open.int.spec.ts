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
import { HeldAuctionsNotifier } from './held-auctions-notifier';
import { NotifyHeldAuctionsUsecase } from './notify-held-auctions.usecase';
import { NotifyHeldAuctionsUsecaseDb } from './notify-held-auctions.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const ONE_MINUTE_MILLIS = 60_000;

describe.skipIf(!reachable)('notify then open (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let notifier: DeepMockProxy<Notifier>;
  let notifyHeld: NotifyHeldAuctionsUsecase;
  let athleteIdentifier: string;
  let raceEntryIdentifier: string;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  beforeEach(async () => {
    await prisma.auction.deleteMany();
    await prisma.raceEntry.deleteMany();
    await prisma.athlete.deleteMany();
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    const config = {
      get: vi.fn().mockReturnValue('http://localhost:5173'),
    } as unknown as ConfigService<EnvironmentVariables, true>;
    notifyHeld = new NotifyHeldAuctionsUsecase(
      new NotifyHeldAuctionsUsecaseDb(prisma),
      new HeldAuctionsNotifier(notifier, config),
    );
    const athlete = await createAthlete(prisma, { emailVerifiedAt: new Date() });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });
    const now = Date.now();

    await createAuction(prisma, {
      raceEntryId: entry.id,
      status: 'SCHEDULED',
      openAt: new Date(now - ONE_MINUTE_MILLIS),
      closeAt: new Date(now + ONE_MINUTE_MILLIS),
    });
    athleteIdentifier = athlete.id;
    raceEntryIdentifier = entry.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete is held by the payout gate', () => {
    it('emails once on the first tick', async () => {
      await expect(notifyHeld.execute(new Date())).resolves.toBe(1);

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'auction_waiting_for_payouts',
          idempotencyKey: `${raceEntryIdentifier}:auction_waiting_for_payouts`,
        }),
      );
    });

    it('sends nothing on the second tick', async () => {
      await notifyHeld.execute(new Date());
      notifier.send.mockClear();

      await expect(notifyHeld.execute(new Date())).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });

    describe('when the athlete becomes ready and the auctions open', () => {
      beforeEach(async () => {
        await notifyHeld.execute(new Date());
        notifier.send.mockClear();
        await prisma.athlete.update({
          where: { id: athleteIdentifier },
          data: {
            stripeConnectAccountId: 'acct_ready',
            stripeConnectDetailsSubmitted: true,
            stripeConnectPayoutsEnabled: true,
          },
        });
        await prisma.auction.updateMany({ where: { raceEntryId: raceEntryIdentifier }, data: { status: 'OPEN' } });
      });

      it('sends no further mail', async () => {
        await expect(notifyHeld.execute(new Date())).resolves.toBe(0);

        expect(notifier.send).not.toHaveBeenCalled();
      });
    });
  });

  describe('when the athlete is ready before the first tick', () => {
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
      await expect(notifyHeld.execute(new Date())).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });
});
