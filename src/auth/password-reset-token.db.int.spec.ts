import { randomUUID } from 'node:crypto';
import type { AthleteId } from '../common/ids';
import { passwordHash } from '../common/password-hash';
import { passwordResetTokenHash, type PasswordResetTokenHash } from '../common/password-reset-token-hash';
import type { PrismaService } from '../prisma/prisma.service';
import { createAthlete } from '../testing/fixture-utilities';
import {
  createThrowawayDatabase,
  DEFAULT_ADMIN_DATABASE_URL,
  isPostgresReachable,
  requireReachableInCi,
  type ThrowawayDatabase,
} from '../testing/throwaway-database';
import { PasswordResetTokenDb } from './password-reset-token.db';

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

describe.skipIf(!reachable)('PasswordResetTokenDb (postgres)', () => {
  let database: ThrowawayDatabase;
  let prisma: PrismaService;
  let db: PasswordResetTokenDb;
  let athleteId: AthleteId;

  async function currentPasswordHash(): Promise<string> {
    const row = await prisma.athlete.findUniqueOrThrow({ where: { id: athleteId } });

    return row.passwordHash;
  }

  beforeAll(async () => {
    database = await createThrowawayDatabase(adminUrl);
    prisma = database.prisma;
    db = new PasswordResetTokenDb(prisma);
  });

  beforeEach(async () => {
    await prisma.passwordResetToken.deleteMany();
    await prisma.refreshToken.deleteMany();
    await prisma.athlete.deleteMany();
    athleteId = (await createAthlete(prisma)).id as AthleteId;
  });

  afterAll(async () => {
    await database?.drop();
  });

  describe('when a valid token is consumed', () => {
    it('updates the password hash and revokes live refresh tokens', async () => {
      const tokenHash = freshTokenHash();

      await db.issueToken({ athleteId, tokenHash, expiresAt: later });
      await prisma.refreshToken.createMany({
        data: [
          { athleteId, tokenHash: randomUUID(), expiresAt: later },
          { athleteId, tokenHash: randomUUID(), expiresAt: later },
        ],
      });

      const result = await db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now });

      expect(result).toEqual({ outcome: 'reset', athleteId });
      expect(await currentPasswordHash()).toBe(newHash);
      expect(await prisma.refreshToken.count({ where: { athleteId, revokedAt: null } })).toBe(0);
    });
  });

  describe('when the same token is consumed twice', () => {
    it('yields invalid the second time', async () => {
      const tokenHash = freshTokenHash();

      await db.issueToken({ athleteId, tokenHash, expiresAt: later });
      await db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now });

      await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
        outcome: 'invalid',
      });
    });
  });

  describe('when two consumes race', () => {
    it('lets exactly one reset win', async () => {
      const tokenHash = freshTokenHash();

      await db.issueToken({ athleteId, tokenHash, expiresAt: later });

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

      await db.issueToken({ athleteId, tokenHash, expiresAt: earlier });

      await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
        outcome: 'invalid',
      });
      expect(await currentPasswordHash()).toBe(before);
    });
  });

  describe('when the athlete is banned', () => {
    it('yields athlete_banned and keeps the password', async () => {
      const tokenHash = freshTokenHash();
      const before = await currentPasswordHash();

      await db.issueToken({ athleteId, tokenHash, expiresAt: later });
      await prisma.athlete.update({ where: { id: athleteId }, data: { isBanned: true } });

      await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
        outcome: 'athlete_banned',
        athleteId,
      });
      expect(await currentPasswordHash()).toBe(before);
    });
  });

  describe('when a second token is issued', () => {
    describe('and the first is confirmed', () => {
      it('keeps both usable until one is confirmed, then voids the sibling', async () => {
        const first = freshTokenHash();
        const second = freshTokenHash();

        await db.issueToken({ athleteId, tokenHash: first, expiresAt: later });
        await db.issueToken({ athleteId, tokenHash: second, expiresAt: later });

        expect(await prisma.passwordResetToken.count({ where: { athleteId, usedAt: null } })).toBe(2);

        await expect(db.consumeAndResetPassword({ tokenHash: first, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'reset',
          athleteId,
        });
        await expect(db.consumeAndResetPassword({ tokenHash: second, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'invalid',
        });
      });
    });
  });

  describe('when the athlete is deleted', () => {
    it('cascades its tokens', async () => {
      await db.issueToken({ athleteId, tokenHash: freshTokenHash(), expiresAt: later });

      await prisma.athlete.delete({ where: { id: athleteId } });

      expect(await prisma.passwordResetToken.count()).toBe(0);
    });
  });
});
