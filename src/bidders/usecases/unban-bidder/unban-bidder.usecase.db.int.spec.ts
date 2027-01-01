import { BIDDER_STRIKE_REASON } from '../../../common/bidder-strike-reason';
import { bidderId as toBidderId, type BidderId } from '../../../common/ids';
import type { PrismaService } from '../../../prisma/prisma.service';
import { createBidder } from '../../../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../../../testing/throwaway-database';

import { UnbanBidderUsecaseDb } from './unban-bidder.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);

const at = new Date();

describe.skipIf(!reachable)('UnbanBidderUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: UnbanBidderUsecaseDb;
  let bidderId: BidderId;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new UnbanBidderUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.bidderStrike.deleteMany();
    await prisma.bidder.deleteMany();

    bidderId = toBidderId((await createBidder(prisma)).id);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the bidder does not exist', () => {
    it('reports not found', async () => {
      await expect(db.unban({ bidderId: toBidderId('missing'), at })).resolves.toEqual({ status: 'not_found' });
    });
  });

  describe('when the bidder has no ban', () => {
    it('reports not banned', async () => {
      await expect(db.unban({ bidderId, at })).resolves.toEqual({ status: 'not_banned' });
    });
  });

  describe('when the temporary ban already expired', () => {
    it('reports not banned and keeps the columns', async () => {
      const banExpiresAt = new Date(at.getTime() - 60_000);
      await prisma.bidder.update({
        where: { id: bidderId },
        data: { bannedAt: new Date(at.getTime() - 3_600_000), banExpiresAt, banReason: 'strike_limit' },
      });

      await expect(db.unban({ bidderId, at })).resolves.toEqual({ status: 'not_banned' });
      await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
        banExpiresAt,
      });
    });
  });

  describe('when the bidder is banned', () => {
    it('clears the ban columns and keeps the strikes', async () => {
      await prisma.bidder.update({
        where: { id: bidderId },
        data: { bannedAt: new Date(at.getTime() - 60_000), banExpiresAt: null, banReason: 'strike_limit' },
      });
      await prisma.bidderStrike.create({ data: { bidderId, reason: BIDDER_STRIKE_REASON.PAYMENT_FAILED } });

      await expect(db.unban({ bidderId, at })).resolves.toEqual({ status: 'unbanned' });

      await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
        bannedAt: null,
        banExpiresAt: null,
        banReason: null,
      });
      await expect(prisma.bidderStrike.count({ where: { bidderId } })).resolves.toBe(1);
    });

    describe('when unban runs twice concurrently', () => {
      it('unbans once and reports not banned for the other', async () => {
        await prisma.bidder.update({
          where: { id: bidderId },
          data: { bannedAt: new Date(at.getTime() - 60_000), banExpiresAt: null, banReason: 'manual' },
        });

        const results = await Promise.all([db.unban({ bidderId, at }), db.unban({ bidderId, at })]);

        expect(results.map((result) => result.status).sort()).toEqual(['not_banned', 'unbanned']);
      });
    });
  });
});
