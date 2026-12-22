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
import { HeldAuctionsNotifier } from '../notify-held-auctions/held-auctions-notifier';
import { NotifyHeldAuctionsUsecase } from '../notify-held-auctions/notify-held-auctions.usecase';
import { NotifyHeldAuctionsUsecaseDb } from '../notify-held-auctions/notify-held-auctions.usecase.db';
import { NotifyPreOpenPayoutsUsecase } from './notify-pre-open-payouts.usecase';
import { NotifyPreOpenPayoutsUsecaseDb } from './notify-pre-open-payouts.usecase.db';
import { PreOpenPayoutsNotifier } from './pre-open-payouts-notifier';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const HOUR_MILLIS = 3_600_000;

describe.skipIf(!reachable)('pre-open nudge tick (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let notifier: DeepMockProxy<Notifier>;
  let notifyPreOpen: NotifyPreOpenPayoutsUsecase;
  let notifyHeld: NotifyHeldAuctionsUsecase;
  let athleteIdentifier: string;
  let raceEntryIdentifier: string;
  let now: Date;
  let openAt: Date;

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
    notifyPreOpen = new NotifyPreOpenPayoutsUsecase(
      new NotifyPreOpenPayoutsUsecaseDb(prisma),
      new PreOpenPayoutsNotifier(notifier, config),
    );
    notifyHeld = new NotifyHeldAuctionsUsecase(
      new NotifyHeldAuctionsUsecaseDb(prisma),
      new HeldAuctionsNotifier(notifier, config),
    );
    now = new Date();
    openAt = new Date(now.getTime() + 40 * HOUR_MILLIS);
    const athlete = await createAthlete(prisma, { emailVerifiedAt: now });
    const entry = await createRaceEntry(prisma, { athleteId: athlete.id });

    await createAuction(prisma, {
      raceEntryId: entry.id,
      status: 'SCHEDULED',
      openAt,
      closeAt: new Date(openAt.getTime() + 168 * HOUR_MILLIS),
    });
    athleteIdentifier = athlete.id;
    raceEntryIdentifier = entry.id;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the athlete is not payout ready', () => {
    it('nudges once on the first tick', async () => {
      await expect(notifyPreOpen.execute(now)).resolves.toBe(1);

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'payout_setup_nudge',
          idempotencyKey: `${raceEntryIdentifier}:payout_setup_nudge`,
        }),
      );
    });

    it('sends nothing on the second tick', async () => {
      await notifyPreOpen.execute(now);
      notifier.send.mockClear();

      await expect(notifyPreOpen.execute(now)).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });

    describe('when the opening instant passes and the athlete is still not ready', () => {
      let afterOpen: Date;

      beforeEach(async () => {
        await notifyPreOpen.execute(now);
        notifier.send.mockClear();
        afterOpen = new Date(openAt.getTime() + HOUR_MILLIS);
      });

      it('still sends the hold email', async () => {
        await expect(notifyHeld.execute(afterOpen)).resolves.toBe(1);

        expect(notifier.send).toHaveBeenCalledWith(expect.objectContaining({ kind: 'auction_waiting_for_payouts' }));
      });

      it('sends no second nudge', async () => {
        await expect(notifyPreOpen.execute(afterOpen)).resolves.toBe(0);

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
      await expect(notifyPreOpen.execute(now)).resolves.toBe(0);

      expect(notifier.send).not.toHaveBeenCalled();
    });
  });
});
