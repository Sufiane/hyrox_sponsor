import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedError } from '../../../common/domain-error';
import { bidderId, type BidderId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';
import { BidderRecoveryTokenService } from '../../bidder-recovery-token.service';
import { BidderTokenService } from '../../bidder-token.service';
import { RequestBidderRecoveryUsecaseDb } from '../request-bidder-recovery/request-bidder-recovery.usecase.db';
import { RedeemBidderRecoveryUsecase } from './redeem-bidder-recovery.usecase';
import { RedeemBidderRecoveryUsecaseDb } from './redeem-bidder-recovery.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const SECRET = 'integration-secret-integration-secret';
const TTL_MS = 900_000;

describe.skipIf(!reachable)('RedeemBidderRecoveryUsecase (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let recoveryTokens: BidderRecoveryTokenService;
  let bidderTokens: BidderTokenService;
  let requestDb: RequestBidderRecoveryUsecaseDb;
  let usecase: RedeemBidderRecoveryUsecase;

  async function createBidder(email: string): Promise<BidderId> {
    const created = await prisma.bidder.create({ data: { email } });

    return bidderId(created.id);
  }

  async function issueLink(id: BidderId, ttlMs: number = TTL_MS): Promise<string> {
    const created = recoveryTokens.create();
    const now = new Date();

    await requestDb.issueToken({
      bidderId: id,
      tokenHash: created.hash,
      expiresAt: new Date(now.getTime() + ttlMs),
      now,
    });

    return created.token;
  }

  async function expire(id: BidderId): Promise<void> {
    await prisma.$executeRaw`
      UPDATE "bidder_recovery_tokens"
      SET "expires_at" = now() - make_interval(secs => ${60}::double precision)
      WHERE "bidder_id" = ${id}`;
  }

  async function storedVersion(id: BidderId): Promise<number> {
    const bidder = await prisma.bidder.findUniqueOrThrow({ where: { id }, select: { tokenVersion: true } });

    return bidder.tokenVersion;
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    recoveryTokens = new BidderRecoveryTokenService();
    bidderTokens = new BidderTokenService(new JwtService({ secret: SECRET }), { ttlSeconds: 900 });
    requestDb = new RequestBidderRecoveryUsecaseDb(prisma);
    usecase = new RedeemBidderRecoveryUsecase(new RedeemBidderRecoveryUsecaseDb(prisma), recoveryTokens, bidderTokens);
  });

  afterAll(async () => {
    await database?.drop();
  });

  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when a valid link is redeemed', () => {
    it('issues a token at the next version and burns the link', async () => {
      const id = await createBidder('valid@example.com');
      const oldToken = (await bidderTokens.issue(id, 0)).token;
      const link = await issueLink(id);

      const result = await usecase.execute({ token: link });

      const verified = await bidderTokens.verify(result.bidderToken);
      expect(verified).toEqual({ bidderId: id, tokenVersion: 1 });
      expect(await storedVersion(id)).toBe(1);
      const rows = await prisma.bidderRecoveryToken.findMany({ where: { bidderId: id } });
      expect(rows).toHaveLength(1);
      expect(rows[0].usedAt).not.toBeNull();
      const stale = await bidderTokens.verify(oldToken);
      expect(() => bidderTokens.assertCurrent(stale, { id, tokenVersion: 1 })).toThrow(UnauthorizedError);
    });

    describe('and the same link is redeemed again', () => {
      it('rejects with bidder_recovery_link_invalid and leaves the version alone', async () => {
        const id = await createBidder('replay@example.com');
        const link = await issueLink(id);
        await usecase.execute({ token: link });

        await expect(usecase.execute({ token: link })).rejects.toMatchObject({
          message: 'bidder_recovery_link_invalid',
        });
        expect(await storedVersion(id)).toBe(1);
      });
    });
  });

  describe('when the link is expired', () => {
    it('rejects and leaves the version alone', async () => {
      const id = await createBidder('expired@example.com');
      const link = await issueLink(id);
      await expire(id);

      await expect(usecase.execute({ token: link })).rejects.toMatchObject({
        message: 'bidder_recovery_link_invalid',
      });
      expect(await storedVersion(id)).toBe(0);
    });
  });

  describe('when the link is unknown', () => {
    it('rejects', async () => {
      await expect(usecase.execute({ token: recoveryTokens.create().token })).rejects.toMatchObject({
        message: 'bidder_recovery_link_invalid',
      });
    });
  });

  describe('when a newer link superseded the first', () => {
    it('rejects the first and accepts the second', async () => {
      const id = await createBidder('superseded@example.com');
      const first = await issueLink(id);
      const second = await issueLink(id);

      await expect(usecase.execute({ token: first })).rejects.toMatchObject({
        message: 'bidder_recovery_link_invalid',
      });
      const result = await usecase.execute({ token: second });

      expect((await bidderTokens.verify(result.bidderToken)).tokenVersion).toBe(1);
      expect(await storedVersion(id)).toBe(1);
    });
  });

  describe('when two redeems race on one link', () => {
    it('lets exactly one win and bumps the version once', async () => {
      const id = await createBidder('race@example.com');
      const link = await issueLink(id);

      const outcomes = await Promise.allSettled([usecase.execute({ token: link }), usecase.execute({ token: link })]);

      expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
      const rejected = outcomes.filter((outcome) => outcome.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toMatchObject({ message: 'bidder_recovery_link_invalid' });
      expect(await storedVersion(id)).toBe(1);
    });
  });

  describe('when the bidder has a saved card', () => {
    it('bumps the version by exactly one', async () => {
      const id = await createBidder('carded@example.com');
      await prisma.$executeRaw`
        UPDATE "bidders"
        SET "default_payment_method_id" = 'pm_1', "card_brand" = 'visa', "card_last4" = '4242'
        WHERE "id" = ${id}`;
      const before = await storedVersion(id);
      const link = await issueLink(id);

      await usecase.execute({ token: link });

      expect(await storedVersion(id)).toBe(before + 1);
    });
  });
});
