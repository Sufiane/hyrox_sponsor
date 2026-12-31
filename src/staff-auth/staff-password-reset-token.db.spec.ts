import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { StaffId } from '../common/ids';
import { passwordHash, type PasswordHash } from '../common/password-hash';
import { passwordResetTokenHash, type PasswordResetTokenHash } from '../common/password-reset-token-hash';
import type { PrismaService } from '../prisma/prisma.service';
import { StaffPasswordResetTokenDb } from './staff-password-reset-token.db';

type TokenRow = {
  id: string;
  staffId: string;
  usedAt: Date | null;
  expiresAt: Date;
  staff: { isActive: boolean };
};

describe('StaffPasswordResetTokenDb', () => {
  const staffId = 'staff-1' as StaffId;
  const tokenHash: PasswordResetTokenHash = passwordResetTokenHash('c'.repeat(64));
  const newHash: PasswordHash = passwordHash('$argon2id$new');
  const now = new Date('2026-12-31T12:00:00Z');
  const expiresAt = new Date('2026-12-31T13:00:00Z');
  let prisma: DeepMockProxy<PrismaService>;
  let db: StaffPasswordResetTokenDb;

  function mockTransaction(tokenRow: TokenRow | null, consumedCount = 1): DeepMockProxy<PrismaService> {
    const tx = mockDeep<PrismaService>();
    tx.staffPasswordResetToken.findUnique.mockResolvedValue(tokenRow as never);
    tx.staffPasswordResetToken.updateMany.mockResolvedValue({ count: consumedCount });
    prisma.$transaction.mockImplementation(async (callback: unknown) => {
      const run = callback as (inner: typeof tx) => Promise<never>;

      return run(tx);
    });

    return tx;
  }

  function validRow(overrides: Partial<TokenRow> = {}): TokenRow {
    return { id: 'token-1', staffId, usedAt: null, expiresAt, staff: { isActive: true }, ...overrides };
  }

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new StaffPasswordResetTokenDb(prisma);
  });

  describe('issueToken', () => {
    it('creates the token without voiding earlier ones', async () => {
      prisma.staffPasswordResetToken.create.mockResolvedValue({ id: 'token-1' } as never);

      const created = await db.issueToken({ staffId, tokenHash, expiresAt });

      expect(created).toEqual({ id: 'token-1' });
      expect(prisma.staffPasswordResetToken.create).toHaveBeenCalledWith({
        data: { staffId, tokenHash, expiresAt },
        select: { id: true },
      });
      expect(prisma.staffPasswordResetToken.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('findLatestCreatedAt', () => {
    describe('when a token exists', () => {
      it('returns its createdAt', async () => {
        prisma.staffPasswordResetToken.findFirst.mockResolvedValue({ createdAt: now } as never);

        await expect(db.findLatestCreatedAt(staffId)).resolves.toBe(now);
        expect(prisma.staffPasswordResetToken.findFirst).toHaveBeenCalledWith({
          where: { staffId },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
      });
    });

    describe('when none exists', () => {
      it('returns null', async () => {
        prisma.staffPasswordResetToken.findFirst.mockResolvedValue(null);

        await expect(db.findLatestCreatedAt(staffId)).resolves.toBeNull();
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
        expect(tx.staffPasswordResetToken.updateMany).not.toHaveBeenCalled();
        expect(tx.staffMember.update).not.toHaveBeenCalled();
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

    describe('when the staff member is inactive', () => {
      it('returns staff_inactive and writes nothing', async () => {
        const tx = mockTransaction(validRow({ staff: { isActive: false } }));

        await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'staff_inactive',
          staffId,
        });
        expect(tx.staffPasswordResetToken.updateMany).not.toHaveBeenCalled();
        expect(tx.staffMember.update).not.toHaveBeenCalled();
      });
    });

    describe('when the guarded consume loses a race', () => {
      it('returns invalid and does not write the password', async () => {
        const tx = mockTransaction(validRow(), 0);

        await expect(db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now })).resolves.toEqual({
          outcome: 'invalid',
        });
        expect(tx.staffMember.update).not.toHaveBeenCalled();
      });
    });

    describe('when the token is valid', () => {
      it('consumes it, sets the password, voids siblings and revokes sessions in order', async () => {
        const tx = mockTransaction(validRow());

        const result = await db.consumeAndResetPassword({ tokenHash, passwordHash: newHash, now });

        expect(result).toEqual({ outcome: 'reset', staffId });
        expect(tx.staffPasswordResetToken.updateMany).toHaveBeenNthCalledWith(1, {
          where: { id: 'token-1', usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        expect(tx.staffMember.update).toHaveBeenCalledWith({
          where: { id: staffId },
          data: { passwordHash: newHash, tokensValidAfter: now },
        });
        expect(tx.staffPasswordResetToken.updateMany).toHaveBeenNthCalledWith(2, {
          where: { staffId, usedAt: null },
          data: { usedAt: now },
        });
        expect(tx.staffRefreshToken.updateMany).toHaveBeenCalledWith({
          where: { staffId, revokedAt: null },
          data: { revokedAt: now },
        });
        expect(tx.staffPasswordResetToken.updateMany.mock.invocationCallOrder[0]).toBeLessThan(
          tx.staffMember.update.mock.invocationCallOrder[0],
        );
      });
    });
  });
});
