import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { EmailVerificationTokenDb } from './email-verification-token.db';
import type { AthleteId } from '../common/ids';
import { emailVerificationTokenHash, type EmailVerificationTokenHash } from '../common/email-verification-token-hash';
import type { PrismaService } from '../prisma/prisma.service';

type TokenRow = {
  id: string;
  athleteId: AthleteId;
  usedAt: Date | null;
  expiresAt: Date;
  athlete: { isBanned: boolean };
};

describe('EmailVerificationTokenDb', () => {
  const athleteId = 'athlete-1' as AthleteId;
  const tokenHash: EmailVerificationTokenHash = emailVerificationTokenHash('c'.repeat(64));
  const now = new Date('2026-12-06T12:00:00Z');
  const expiresAt = new Date('2026-12-07T12:00:00Z');
  let prisma: DeepMockProxy<PrismaService>;
  let db: EmailVerificationTokenDb;

  function mockTransaction(tokenRow: TokenRow | null): DeepMockProxy<PrismaService> {
    const tx = mockDeep<PrismaService>();
    tx.emailVerificationToken.findUnique.mockResolvedValue(tokenRow as never);
    tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 1 });
    tx.emailVerificationToken.create.mockResolvedValue({ id: 'token-1' } as never);
    tx.athlete.updateMany.mockResolvedValue({ count: 1 });
    prisma.$transaction.mockImplementation(async (callback: unknown) => {
      const run = callback as (inner: typeof tx) => Promise<never>;

      return run(tx);
    });

    return tx;
  }

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new EmailVerificationTokenDb(prisma);
  });

  describe('issueToken', () => {
    it('voids prior unused tokens, then creates the new token', async () => {
      const tx = mockTransaction(null);

      const created = await db.issueToken({ athleteId, tokenHash, expiresAt, now });

      expect(created).toEqual({ id: 'token-1' });
      expect(tx.emailVerificationToken.updateMany).toHaveBeenCalledWith({
        where: { athleteId, usedAt: null },
        data: { usedAt: now },
      });
      expect(tx.emailVerificationToken.create).toHaveBeenCalledWith({
        data: { athleteId, tokenHash, expiresAt },
        select: { id: true },
      });
    });
  });

  describe('findLatestCreatedAt', () => {
    describe('when a token exists', () => {
      it('returns its createdAt', async () => {
        prisma.emailVerificationToken.findFirst.mockResolvedValue({ createdAt: now } as never);

        expect(await db.findLatestCreatedAt(athleteId)).toEqual(now);
      });
    });

    describe('when no token exists', () => {
      it('returns null', async () => {
        prisma.emailVerificationToken.findFirst.mockResolvedValue(null);

        expect(await db.findLatestCreatedAt(athleteId)).toBeNull();
      });
    });
  });

  describe('consumeAndVerifyAthlete', () => {
    describe('when the token does not exist', () => {
      it('returns invalid', async () => {
        mockTransaction(null);

        expect(await db.consumeAndVerifyAthlete(tokenHash, now)).toBe('invalid');
      });
    });

    describe('when the token was already used', () => {
      it('returns invalid', async () => {
        mockTransaction({ id: 'token-1', athleteId, usedAt: now, expiresAt, athlete: { isBanned: false } });

        expect(await db.consumeAndVerifyAthlete(tokenHash, now)).toBe('invalid');
      });
    });

    describe('when the token has expired', () => {
      it('returns invalid', async () => {
        mockTransaction({
          id: 'token-1',
          athleteId,
          usedAt: null,
          expiresAt: new Date('2026-12-06T11:00:00Z'),
          athlete: { isBanned: false },
        });

        expect(await db.consumeAndVerifyAthlete(tokenHash, now)).toBe('invalid');
      });
    });

    describe('when the athlete is banned', () => {
      it('returns athlete_banned without consuming the token', async () => {
        const tx = mockTransaction({
          id: 'token-1',
          athleteId,
          usedAt: null,
          expiresAt,
          athlete: { isBanned: true },
        });

        expect(await db.consumeAndVerifyAthlete(tokenHash, now)).toBe('athlete_banned');
        expect(tx.emailVerificationToken.updateMany).not.toHaveBeenCalled();
      });
    });

    describe('when the token is valid', () => {
      it('consumes the token and verifies the athlete', async () => {
        const tx = mockTransaction({
          id: 'token-1',
          athleteId,
          usedAt: null,
          expiresAt,
          athlete: { isBanned: false },
        });

        expect(await db.consumeAndVerifyAthlete(tokenHash, now)).toBe('verified');
        expect(tx.emailVerificationToken.updateMany).toHaveBeenCalledWith({
          where: { id: 'token-1', usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now },
        });
        expect(tx.athlete.updateMany).toHaveBeenCalledWith({
          where: { id: athleteId, emailVerifiedAt: null },
          data: { emailVerifiedAt: now },
        });
      });
    });

    describe('when the token is consumed concurrently', () => {
      it('returns invalid', async () => {
        const tx = mockTransaction({
          id: 'token-1',
          athleteId,
          usedAt: null,
          expiresAt,
          athlete: { isBanned: false },
        });
        tx.emailVerificationToken.updateMany.mockResolvedValue({ count: 0 });

        expect(await db.consumeAndVerifyAthlete(tokenHash, now)).toBe('invalid');
        expect(tx.athlete.updateMany).not.toHaveBeenCalled();
      });
    });
  });
});
