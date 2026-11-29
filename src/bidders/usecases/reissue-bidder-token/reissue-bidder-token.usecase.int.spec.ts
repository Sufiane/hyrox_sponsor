import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { bidderId, type BidderId } from '../../../common/ids';
import {
  stripeCustomerId,
  stripePaymentMethodId,
  stripeSetupIntentId,
  type StripePaymentMethodId,
  type StripeSetupIntentId,
} from '../../../common/stripe-ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { PaymentMethodSnapshot, SetupIntentSnapshot, StripeGateway } from '../../../stripe/stripe-gateway';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { BidderTokenService } from '../../bidder-token.service';
import { SyncPaymentMethodUsecase } from '../sync-payment-method/sync-payment-method.usecase';
import { SyncPaymentMethodUsecaseDb } from '../sync-payment-method/sync-payment-method.usecase.db';
import { ReissueBidderTokenUsecase } from './reissue-bidder-token.usecase';
import { ReissueBidderTokenUsecaseDb } from './reissue-bidder-token.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const SECRET = 'integration-secret-integration-secret';

describe.skipIf(!reachable)('ReissueBidderTokenUsecase (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let tokens: BidderTokenService;
  let sync: SyncPaymentMethodUsecase;
  let usecase: ReissueBidderTokenUsecase;
  const intentsById = new Map<string, SetupIntentSnapshot>();
  const ownerByPaymentMethod = new Map<string, string>();

  async function seedBidder(email: string, customer: string): Promise<{ id: BidderId; oldToken: string }> {
    const created = await prisma.bidder.create({ data: { email, stripeCustomerId: customer } });
    const id = bidderId(created.id);

    return { id, oldToken: (await tokens.issue(id, 0)).token };
  }

  function succeededIntent(name: string, customer: string, paymentMethod: string): string {
    const clientSecret = `seti_${name}_secret_ok`;

    intentsById.set(`seti_${name}`, {
      id: stripeSetupIntentId(`seti_${name}`),
      clientSecret,
      status: 'succeeded',
      customerId: stripeCustomerId(customer),
      paymentMethodId: stripePaymentMethodId(paymentMethod),
      paymentMethodTypes: ['card'],
    });
    ownerByPaymentMethod.set(paymentMethod, customer);

    return clientSecret;
  }

  function webhookSync(name: string, customer: string, paymentMethod: string): ReturnType<typeof sync.execute> {
    return sync.execute({
      setupIntentId: stripeSetupIntentId(`seti_${name}`),
      customerId: stripeCustomerId(customer),
      paymentMethodId: stripePaymentMethodId(paymentMethod),
    });
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    tokens = new BidderTokenService(new JwtService({ secret: SECRET }), { ttlSeconds: 900 });
    const gateway = {
      retrieveSetupIntent: async (id: StripeSetupIntentId): Promise<SetupIntentSnapshot> => {
        const intent = intentsById.get(id);

        if (intent === undefined) {
          throw new Error(`unknown setup intent ${id}`);
        }

        return intent;
      },
      retrievePaymentMethod: async (id: StripePaymentMethodId): Promise<PaymentMethodSnapshot> => ({
        id,
        customerId: stripeCustomerId(ownerByPaymentMethod.get(id) ?? 'cus_unset'),
        brand: 'visa',
        last4: '4242',
        expMonth: 12,
        expYear: 2030,
      }),
    } as unknown as StripeGateway;

    sync = new SyncPaymentMethodUsecase(new SyncPaymentMethodUsecaseDb(prisma), gateway);
    usecase = new ReissueBidderTokenUsecase(new ReissueBidderTokenUsecaseDb(prisma), gateway, tokens, sync);
  });

  afterAll(async () => {
    await database?.drop();
  });

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the webhook has not landed', () => {
    it('saves the card inline and issues a token at version 1', async () => {
      const { id, oldToken } = await seedBidder('inline@x.com', 'cus_inline');
      const secret = succeededIntent('inline', 'cus_inline', 'pm_inline');

      const result = await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

      expect(await tokens.verify(result.bidderToken)).toEqual({ bidderId: id, tokenVersion: 1 });
      expect(await prisma.bidder.findUniqueOrThrow({ where: { id } })).toMatchObject({
        defaultPaymentMethodId: 'pm_inline',
        tokenVersion: 1,
      });
    });
  });

  describe('when the webhook already saved the card', () => {
    it('does not bump the version again', async () => {
      const { id, oldToken } = await seedBidder('landed@x.com', 'cus_landed');
      const secret = succeededIntent('landed', 'cus_landed', 'pm_landed');
      await webhookSync('landed', 'cus_landed', 'pm_landed');

      const result = await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

      expect((await tokens.verify(result.bidderToken)).tokenVersion).toBe(1);
      expect((await prisma.bidder.findUniqueOrThrow({ where: { id } })).tokenVersion).toBe(1);
    });
  });

  describe('when a squatter presents their own later setup intent', () => {
    it('is rejected and the owner card stays', async () => {
      const { id, oldToken } = await seedBidder('squat@x.com', 'cus_squat');
      const ownerSecret = succeededIntent('owner', 'cus_squat', 'pm_owner');
      const squatterSecret = succeededIntent('squatter', 'cus_squat', 'pm_squatter');
      await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: ownerSecret });

      await expect(usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: squatterSecret })).rejects.toThrow(
        'bidder_token_required',
      );
      expect(await prisma.bidder.findUniqueOrThrow({ where: { id } })).toMatchObject({
        defaultPaymentMethodId: 'pm_owner',
        tokenVersion: 1,
      });
    });
  });

  describe('when the exchange is replayed with the old token', () => {
    it('returns another token at the same version', async () => {
      const { id, oldToken } = await seedBidder('replay@x.com', 'cus_replay');
      const secret = succeededIntent('replay', 'cus_replay', 'pm_replay');

      await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });
      const second = await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

      expect((await tokens.verify(second.bidderToken)).tokenVersion).toBe(1);
      expect((await prisma.bidder.findUniqueOrThrow({ where: { id } })).tokenVersion).toBe(1);
    });
  });

  describe('when the exchange is replayed with the reissued token', () => {
    it('is rejected', async () => {
      const { oldToken } = await seedBidder('rechain@x.com', 'cus_rechain');
      const secret = succeededIntent('rechain', 'cus_rechain', 'pm_rechain');
      const first = await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

      await expect(
        usecase.execute({ bidderToken: first.bidderToken, setupIntentClientSecret: secret }),
      ).rejects.toThrow('bidder_token_required');
    });
  });

  describe('when the webhook sync and the exchange run concurrently', () => {
    it('bumps the version once', async () => {
      const { id, oldToken } = await seedBidder('race@x.com', 'cus_race');
      const secret = succeededIntent('race', 'cus_race', 'pm_race');

      const [result] = await Promise.all([
        usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret }),
        webhookSync('race', 'cus_race', 'pm_race'),
      ]);

      expect((await tokens.verify(result.bidderToken)).tokenVersion).toBe(1);
      expect((await prisma.bidder.findUniqueOrThrow({ where: { id } })).tokenVersion).toBe(1);
    });
  });

  describe('when the old token is checked against the version afterwards', () => {
    it('still carries version 0', async () => {
      const { oldToken } = await seedBidder('stale@x.com', 'cus_stale');
      const secret = succeededIntent('stale', 'cus_stale', 'pm_stale');

      await usecase.execute({ bidderToken: oldToken, setupIntentClientSecret: secret });

      expect((await tokens.verify(oldToken)).tokenVersion).toBe(0);
    });
  });
});
