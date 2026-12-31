import { randomUUID } from 'node:crypto';
import type { StaffId } from '../common/ids';
import { passwordHash } from '../common/password-hash';
import { passwordResetTokenHash, type PasswordResetTokenHash } from '../common/password-reset-token-hash';
import type { PrismaService } from '../prisma/prisma.service';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { StaffPasswordResetTokenDb } from './staff-password-reset-token.db';

const adminUrl = process.env.TEST_ADMIN_DATABASE_URL ?? DEFAULT_ADMIN_DATABASE_URL;
const reachable = requireReachableInCi(await isPostgresReachable(adminUrl), process.env);
const HOUR_MILLIS = 3_600_000;
const now = new Date('2026-12-31T12:00:00Z');
const later = new Date(now.getTime() + HOUR_MILLIS);
const earlier = new Date(now.getTime() - HOUR_MILLIS);
const newHash = passwordHash('$argon2id$new-password-hash');

function freshTokenHash(): PasswordResetTokenHash {
  return passwordResetTokenHash(randomUUID().replaceAll('-', '').repeat(2));
}

describe.skipIf(!reachable)('StaffPasswordResetTokenDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: StaffPasswordResetTokenDb;
  let staffId: StaffId;

  async function currentPasswordHash(): Promise<string> {
    const row = await prisma.staffMember.findUniqueOrThrow({ where: { id: staffId } });

    return row.passwordHash;
  }

  async function currentTokensValidAfter(): Promise<Date | null> {
    const row = await prisma.staffMember.findUniqueOrThrow({ where: { id: staffId } });

    return row.tokensValidAfter;
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new StaffPasswordResetTokenDb(prisma);
  });

  beforeEach(async () => {
    await prisma.staffPasswordResetToken.deleteMany();
    await prisma.staffRefreshToken.deleteMany();
    await prisma.staffMember.deleteMany();

    const staff = await prisma.staffMember.create({
      data: { name: 'Staff', email: `${randomUUID()}@example.com`, passwordHash: 'hash' },
    });

    staffId = staff.id as StaffId;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when a valid token is consumed', () => {
    it('updates the password, stamps tokensValidAfter and revokes live refresh tokens', async () => {
      const tokenHash = freshTokenHash();

      await db.issueToken({ staffId, tokenHash, expiresAt: later });
      await prisma.staffRefreshToken.createMany({
        data: [
          { staffId, tokenHash: randomUUID(), expiresAt: later },
          { staffId, tokenHash: randomUUID(), expiresAt: later },
        ],
      });

      const result = await db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now });

      expect(result).toEqual({ outcome: 'reset', staffId });
      expect(await currentPasswordHash()).toBe(newHash);
      expect(await currentTokensValidAfter()).toEqual(now);
      expect(await prisma.staffRefreshToken.count({ where: { staffId, revokedAt: null } })).toBe(0);
    });
  });

  describe('when the same token is consumed twice', () => {
    it('yields invalid the second time', async () => {
      const tokenHash = freshTokenHash();

      await db.issueToken({ staffId, tokenHash, expiresAt: later });
      await db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now });

      await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
        outcome: 'invalid',
      });
    });
  });

  describe('when two consumes race', () => {
    it('lets exactly one reset win', async () => {
      const tokenHash = freshTokenHash();

      await db.issueToken({ staffId, tokenHash, expiresAt: later });

      const results = await Promise.all([
        db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now }),
        db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now }),
      ]);

      expect(results.filter((result) => result.outcome === 'reset')).toHaveLength(1);
    });
  });

  describe('when the token is expired', () => {
    it('yields invalid and keeps the password', async () => {
      const tokenHash = freshTokenHash();
      const before = await currentPasswordHash();

      await db.issueToken({ staffId, tokenHash, expiresAt: earlier });

      await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
        outcome: 'invalid',
      });
      expect(await currentPasswordHash()).toBe(before);
    });
  });

  describe('when the staff member is inactive', () => {
    it('yields staff_inactive and keeps the password', async () => {
      const tokenHash = freshTokenHash();
      const before = await currentPasswordHash();

      await db.issueToken({ staffId, tokenHash, expiresAt: later });
      await prisma.staffMember.update({ where: { id: staffId }, data: { isActive: false } });

      await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
        outcome: 'staff_inactive',
        staffId,
      });
      expect(await currentPasswordHash()).toBe(before);
    });
  });

  describe('when a second token is issued', () => {
    describe('and the first is confirmed', () => {
      it('keeps both usable until one is confirmed, then voids the sibling', async () => {
        const first = freshTokenHash();
        const second = freshTokenHash();

        await db.issueToken({ staffId, tokenHash: first, expiresAt: later });
        await db.issueToken({ staffId, tokenHash: second, expiresAt: later });

        expect(await prisma.staffPasswordResetToken.count({ where: { staffId, usedAt: null } })).toBe(2);

        await expect(db.consumeAndResetPassword({ tokenHash: first, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'reset',
          staffId,
        });
        await expect(db.consumeAndResetPassword({ tokenHash: second, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'invalid',
        });
      });
    });
  });

  describe('when the staff member is deleted', () => {
    it('cascades its tokens', async () => {
      await db.issueToken({ staffId, tokenHash: freshTokenHash(), expiresAt: later });

      await prisma.staffMember.delete({ where: { id: staffId } });

      expect(await prisma.staffPasswordResetToken.count()).toBe(0);
    });
  });
});
