import { normalizeEmail } from '../common/email';
import type { PrismaService } from '../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { EmailOptOutDb } from './email-opt-out.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const email = normalizeEmail('jane@example.com');

describe.skipIf(!reachable)('EmailOptOutDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: EmailOptOutDb;

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new EmailOptOutDb(prisma);
  });

  afterEach(async () => {
    await prisma.emailOptOut.deleteMany();
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when the same opt-out is added twice', () => {
    it('keeps a single row', async () => {
      await db.add(email, 'OUTBID');
      await db.add(email, 'OUTBID');

      await expect(prisma.emailOptOut.count()).resolves.toBe(1);
      await expect(db.exists(email, 'OUTBID')).resolves.toBe(true);
    });
  });

  describe('when an opt-out is removed', () => {
    it('no longer exists and other categories stay', async () => {
      await db.add(email, 'OUTBID');
      await db.add(email, 'REMINDERS');

      await db.remove(email, 'OUTBID');

      await expect(db.list(email)).resolves.toEqual(['REMINDERS']);
    });
  });

  describe('when removing a category that was never opted out', () => {
    it('does not throw', async () => {
      await expect(db.remove(email, 'OUTBID')).resolves.toBeUndefined();
    });
  });
});
