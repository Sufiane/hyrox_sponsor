import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteId } from '../common/ids';
import { passwordHash, type PasswordHash } from '../common/password-hash';
import { passwordResetTokenHash, type PasswordResetTokenHash } from '../common/password-reset-token-hash';
import type { PrismaService } from '../prisma/prisma.service';
import { PasswordResetTokenDb } from './password-reset-token.db';

type TokenRow = {
  id: string;
  athleteId: string;
  usedAt: Date | null;
  expiresAt: Date;
  athlete: { isBanned: boolean };
};

describe('PasswordResetTokenDb', () => {
  const athleteId = 'athlete-1' as AthleteId;
  const tokenHash: PasswordResetTokenHash = passwordResetTokenHash('c'.repeat(64));
  const newHash: PasswordHash = passwordHash('$argon2id$new');
  const now = new Date('2026-12-31T12:00:00Z');
  const expiresAt = new Date('2026-12-31T13:00:00Z');
  let prisma: DeepMockProxy<PrismaService>;
  let db: PasswordResetTokenDb;

  function mockTransaction(tokenRow: TokenRow | null, consumedCount = 1): DeepMockProxy<PrismaService> {
    const tx = mockDeep<PrismaService>();
    tx.passwordResetToken.findUnique.mockResolvedValue(tokenRow as never);
    tx.passwordResetToken.updateMany.mockResolvedValue({ count: consumedCount });
    prisma.$transaction.mockImplementation(async (callback: unknown) => {
      const run = callback as (inner: typeof tx) => Promise<never>;

      return run(tx);
    });

    return tx;
  }

  function validRow(overrides: Partial<TokenRow> = {}): TokenRow {
    return { id: 'token-1', athleteId, usedAt: null, expiresAt, athlete: { isBanned: false }, ...overrides };
  }

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new PasswordResetTokenDb(prisma);
  });

  describe('issueToken', () => {
    it('creates the token without voiding earlier ones', async () => {
      prisma.passwordResetToken.create.mockResolvedValue({ id: 'token-1' } as never);

      const created = await db.issueToken({ athleteId, tokenHash, expiresAt });

      expect(created).toEqual({ id: 'token-1' });
      expect(prisma.passwordResetToken.create).toHaveBeenCalledWith({
        data: { athleteId, tokenHash, expiresAt },
        select: { id: true },
      });
      expect(prisma.passwordResetToken.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('findLatestCreatedAt', () => {
    describe('when a token exists', () => {
      it('returns its createdAt', async () => {
        prisma.passwordResetToken.findFirst.mockResolvedValue({ createdAt: now } as never);

        await expect(db.findLatestCreatedAt(athleteId)).resolves.toBe(now);
        expect(prisma.passwordResetToken.findFirst).toHaveBeenCalledWith({
          where: { athleteId },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
      });
    });

    describe('when none exists', () => {
      it('returns null', async () => {
        prisma.passwordResetToken.findFirst.mockResolvedValue(null);

        await expect(db.findLatestCreatedAt(athleteId)).resolves.toBeNull();
      });
    });
  });

  describe('consumeAndResetPassword', () => {
    describe('when the token is unknown', () => {
      it('returns invalid and writes nothing', async () => {
        const tx = mockTransaction(null);

        await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'invalid',
        });
        expect(tx.passwordResetToken.updateMany).not.toHaveBeenCalled();
        expect(tx.athlete.update).not.toHaveBeenCalled();
      });
    });

    describe('when the token is already used', () => {
      it('returns invalid', async () => {
        mockTransaction(validRow({ usedAt: now }));

        await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'invalid',
        });
      });
    });

    describe('when the token is expired', () => {
      it('returns invalid', async () => {
        mockTransaction(validRow({ expiresAt: now }));

        await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'invalid',
        });
      });
    });

    describe('when the athlete is banned', () => {
      it('returns athlete_banned and writes nothing', async () => {
        const tx = mockTransaction(validRow({ athlete: { isBanned: true } }));

        await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'athlete_banned',
          athleteId,
        });
        expect(tx.passwordResetToken.updateMany).not.toHaveBeenCalled();
        expect(tx.athlete.update).not.toHaveBeenCalled();
      });
    });

    describe('when the guarded consume loses a race', () => {
      it('returns invalid and does not write the password', async () => {
        const tx = mockTransaction(validRow(), 0);

        await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'invalid',
        });
        expect(tx.athlete.update).not.toHaveBeenCalled();
      });
    });

    describe('when the token is valid', () => {
      it('consumes it, sets the password, voids siblings and revokes sessions in order', async () => {
        const tx = mockTransaction(validRow());

        const result = await db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now });

        expect(result).toEqual({ outcome: 'reset', athleteId });
        expect(tx.passwordResetToken.updateMany).toHaveBeenNthCalledWith(1, {
          where: { id: 'token-1', usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        expect(tx.athlete.update).toHaveBeenCalledWith({ where: { id: athleteId }, data: { passwordHash: newHash } });
        expect(tx.passwordResetToken.updateMany).toHaveBeenNthCalledWith(2, {
          where: { athleteId, usedAt: null },
          data: { usedAt: now },
        });
        expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
          where: { athleteId, revokedAt: null },
          data: { revokedAt: now },
        });
        expect(tx.passwordResetToken.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
          tx.athlete.update.mock.invocationCallOrder[0],
        );
      });
    });
  });
});
