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

import { BanBidderUsecaseDb } from './ban-bidder.usecase.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const bannedAt = new Date('2027-01-01T00:00:00Z');

describe.skipIf(!reachable)('BanBidderUsecaseDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: BanBidderUsecaseDb;
  let bidderId: BidderId;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new BanBidderUsecaseDb(prisma);
  });

  beforeEach(async () => {
    await prisma.bidder.deleteMany();

    bidderId = toBidderId((await createBidder(prisma)).id);
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the bidder does not exist', () => {
    it('returns false', async () => {
      await expect(
        db.ban({ bidderId: toBidderId('missing'), bannedAt, banExpiresAt: null, banReason: 'manual' }),
      ).resolves.toBe(false);
    });
  });

  describe('when the bidder already has a temporary strike_limit ban', () => {
    it('overwrites it with a permanent manual ban', async () => {
      await prisma.bidder.update({
        where: { id: bidderId },
        data: {
          bannedAt: new Date('2026-12-01T00:00:00Z'),
          banExpiresAt: new Date('2026-12-15T00:00:00Z'),
          banReason: 'strike_limit',
        },
      });

      await expect(db.ban({ bidderId, bannedAt, banExpiresAt: null, banReason: 'manual' })).resolves.toBe(true);

      await expect(prisma.bidder.findUniqueOrThrow({ where: { id: bidderId } })).resolves.toMatchObject({
        bannedAt,
        banExpiresAt: null,
        banReason: 'manual',
      });
    });
  });
});
