import { Logger } from '@nestjs/common';
import { AthleteDb } from '../athletes/athlete.db';
import type { AthleteId } from '../common/ids';
import type { StripeConnectAccountId } from '../common/stripe-ids';
import type { PrismaService } from '../prisma/prisma.service';
import { StripeGateway, type ConnectAccountSnapshot } from '../stripe/stripe-gateway';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { createAthlete, createAuction, createPayoutReadyAthlete, createRaceEntry } from '../testing/fixture-utilities';
import { ConnectService } from './connect.service';
import { ListPayoutHoldsUsecase } from './usecases/list-payout-holds/list-payout-holds.usecase';
import { ListPayoutHoldsUsecaseDb } from './usecases/list-payout-holds/list-payout-holds.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = await isPostgresReachable(adminUrl);
const CONCURRENT_REQUESTS = 8;

describe.skipIf(!reachable)('ConnectService (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let service: ConnectService;
  let created: number;
  let release: () => void;
  let latch: Promise<void>;
  let linkedAccounts: StripeConnectAccountId[];

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
  });

  afterAll(async () => {
    await database?.drop();
  });

  beforeEach(() => {
    created = 0;
    latch = new Promise<void>((resolve) => {
      release = resolve;
    });
    linkedAccounts = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const gateway = {
      createExpressAccount: async (): Promise<ConnectAccountSnapshot> => {
        created += 1;

        const accountNumber = created;

        if (created === CONCURRENT_REQUESTS) {
          release();
        }

        await latch;

        return {
          id: `acct_race_${accountNumber}` as StripeConnectAccountId,
          detailsSubmitted: false,
          payoutsEnabled: false,
          transfersActive: false,
          requirementsDue: [],
          disabledReason: null,
        };
      },
      createOnboardingLink: async (accountId: StripeConnectAccountId): Promise<{ url: string; expiresAt: Date }> => {
        linkedAccounts.push(accountId);

        return { url: `https://connect.stripe.test/${accountId}`, expiresAt: new Date() };
      },
      retrieveAccount: async (accountId: StripeConnectAccountId): Promise<ConnectAccountSnapshot> => ({
        id: accountId,
        detailsSubmitted: true,
        payoutsEnabled: true,
        transfersActive: true,
        requirementsDue: [],
        disabledReason: null,
      }),
    } as unknown as StripeGateway;

    service = new ConnectService(
      new AthleteDb(prisma),
      gateway,
      new ListPayoutHoldsUsecase(new ListPayoutHoldsUsecaseDb(prisma)),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when link requests for one athlete run concurrently', () => {
    it('stores exactly one account id and links every request to it', async () => {
      const athlete = await createAthlete(prisma, {
        isAdult: true,
        adultAttestedAt: new Date(),
        emailVerifiedAt: new Date(),
      });
      const athleteId = athlete.id as AthleteId;

      await Promise.all(Array.from({ length: CONCURRENT_REQUESTS }, () => service.createOnboardingLink(athleteId)));

      const stored = await prisma.athlete.findUniqueOrThrow({ where: { id: athlete.id } });

      expect(created).toBe(CONCURRENT_REQUESTS);
      expect(stored.stripeConnectAccountId).toMatch(/^acct_race_/);
      expect(new Set(linkedAccounts)).toEqual(new Set([stored.stripeConnectAccountId]));
      expect(linkedAccounts).toHaveLength(CONCURRENT_REQUESTS);
    });
  });

  describe('when the status is read for an account that was never synced', () => {
    it('syncs readiness and returns READY', async () => {
      const accountId = 'acct_never_synced' as StripeConnectAccountId;
      const athlete = await createAthlete(prisma, { stripeConnectAccountId: accountId });
      const athleteId = athlete.id as AthleteId;

      await expect(service.getStatus(athleteId)).resolves.toEqual({ status: 'READY', requirementsDue: [] });

      const stored = await prisma.athlete.findUniqueOrThrow({ where: { id: athlete.id } });

      expect(stored.stripeConnectSyncedAt).not.toBeNull();
    });
  });

  describe('when payout holds are listed', () => {
    const ONE_DAY_MILLIS = 86_400_000;

    async function seedHeldAndApproved(athleteId: string): Promise<void> {
      const heldEntry = await createRaceEntry(prisma, { athleteId, raceLocalDate: new Date('2027-03-10') });
      const approvedEntry = await createRaceEntry(prisma, { athleteId, raceLocalDate: new Date('2027-03-11') });
      const approved = await createAuction(prisma, {
        raceEntryId: approvedEntry.id,
        status: 'CLOSED',
        outcome: 'PROOF_APPROVED',
      });

      await createAuction(prisma, { raceEntryId: heldEntry.id, status: 'SCHEDULED' });
      await prisma.sponsorshipProof.create({
        data: {
          auctionId: approved.id,
          mediaKey: `sponsorship-proofs/${approved.id}/proof.mp4`,
          mediaKind: 'VIDEO',
          contentType: 'video/mp4',
          sizeBytes: 52_428_800,
          reviewStatus: 'APPROVED',
          reviewedAt: new Date(Date.now() - ONE_DAY_MILLIS),
        },
      });
    }

    describe('and the athlete is not ready', () => {
      it('returns the held and the blocked entries with the status', async () => {
        const athlete = await createAthlete(prisma);

        await seedHeldAndApproved(athlete.id);

        const response = await service.listPayoutHolds(athlete.id as AthleteId);

        expect(response.payoutStatus).toBe('NOT_STARTED');
        expect(response.holds.map((hold) => hold.kind).sort()).toEqual(['AWAITING_OPEN', 'AWAITING_PAYOUT']);
      });
    });

    describe('and the athlete is ready', () => {
      it('returns no holds', async () => {
        const athlete = await createPayoutReadyAthlete(prisma);

        await seedHeldAndApproved(athlete.id);

        await expect(service.listPayoutHolds(athlete.id as AthleteId)).resolves.toEqual({
          payoutStatus: 'READY',
          holds: [],
        });
      });
    });
  });
});
