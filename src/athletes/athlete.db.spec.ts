import { Prisma } from '@prisma/client';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { AthleteDb } from './athlete.db';
import type { NormalizedEmail } from '../common/email';
import type { AthleteId } from '../common/ids';
import { stripeConnectAccountId } from '../common/stripe-ids';
import type { PrismaService } from '../prisma/prisma.service';

function prismaError(code: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('failure', { code, clientVersion: 'test' });
}

describe('AthleteDb requirements due parsing', () => {
  const id = 'athlete-1' as AthleteId;
  let prisma: DeepMockProxy<PrismaService>;
  let db: AthleteDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new AthleteDb(prisma);
  });

  describe.each([
    ['an object', {}],
    ['a string', 'x'],
    ['an array of numbers', [1, 2]],
  ])('when the stored requirements due is %s', (_label, stored) => {
    beforeEach(() => {
      prisma.athlete.findUnique.mockResolvedValue({ id, stripeConnectRequirementsDue: stored } as never);
    });

    it('reads it as null from findById', async () => {
      expect((await db.findById(id))?.stripeConnectRequirementsDue).toBeNull();
    });

    it('reads it as null from findByEmail', async () => {
      expect((await db.findByEmail('a@b.co' as NormalizedEmail))?.stripeConnectRequirementsDue).toBeNull();
    });

    it('reads it as null from findByStripeConnectAccountId', async () => {
      expect(
        (await db.findByStripeConnectAccountId(stripeConnectAccountId('acct_1')))?.stripeConnectRequirementsDue,
      ).toBeNull();
    });
  });

  describe('when the stored requirements due is an array of strings', () => {
    it('returns it', async () => {
      prisma.athlete.findUnique.mockResolvedValue({ id, stripeConnectRequirementsDue: ['external_account'] } as never);

      expect((await db.findById(id))?.stripeConnectRequirementsDue).toEqual(['external_account']);
    });
  });
});

describe('AthleteDb upsertPendingRegistration', () => {
  const email = 'a@b.co' as NormalizedEmail;
  const data = {
    name: 'Jamie Lee',
    email,
    passwordHash: 'hash-1' as never,
    adultAttestedAt: new Date('2026-12-06T12:00:00Z'),
    tosAcceptedAt: new Date('2026-12-06T12:00:00Z'),
    tosVersion: '2026-01-01' as never,
  };
  const row = { id: 'athlete-1', email, stripeConnectRequirementsDue: null };
  let prisma: DeepMockProxy<PrismaService>;
  let db: AthleteDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new AthleteDb(prisma);
  });

  describe('when the email is new', () => {
    it('creates the athlete and reports created', async () => {
      prisma.athlete.create.mockResolvedValue(row as never);

      const result = await db.upsertPendingRegistration(data);

      expect(result.outcome).toBe('created');
      expect(result.athlete).toEqual(row);
      expect(prisma.athlete.create).toHaveBeenCalledWith({ data: { ...data, isAdult: true } });
      expect(prisma.athlete.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('when the email exists and is unverified', () => {
    it('updates the pending registration and reports pending_updated', async () => {
      prisma.athlete.create.mockRejectedValue(prismaError('P2002'));
      prisma.athlete.updateMany.mockResolvedValue({ count: 1 });
      prisma.athlete.findUnique.mockResolvedValue(row as never);

      const result = await db.upsertPendingRegistration(data);

      expect(result.outcome).toBe('pending_updated');
      expect(result.athlete).toEqual(row);
      expect(prisma.athlete.updateMany).toHaveBeenCalledWith({
        where: { email, emailVerifiedAt: null },
        data: {
          name: data.name,
          passwordHash: data.passwordHash,
          adultAttestedAt: data.adultAttestedAt,
          tosAcceptedAt: data.tosAcceptedAt,
          tosVersion: data.tosVersion,
        },
      });
    });
  });

  describe('when the email exists and is already verified', () => {
    it('leaves the athlete untouched and reports already_verified', async () => {
      prisma.athlete.create.mockRejectedValue(prismaError('P2002'));
      prisma.athlete.updateMany.mockResolvedValue({ count: 0 });
      prisma.athlete.findUnique.mockResolvedValue(row as never);

      const result = await db.upsertPendingRegistration(data);

      expect(result.outcome).toBe('already_verified');
      expect(result.athlete).toEqual(row);
    });
  });

  describe('when create fails for another reason', () => {
    it('rethrows without touching the existing athlete', async () => {
      prisma.athlete.create.mockRejectedValue(prismaError('P2025'));

      await expect(db.upsertPendingRegistration(data)).rejects.toThrowError();
      expect(prisma.athlete.updateMany).not.toHaveBeenCalled();
      expect(prisma.athlete.findUnique).not.toHaveBeenCalled();
    });
  });
});

describe('AthleteDb connect readiness', () => {
  const id = 'athlete-1' as AthleteId;
  const accountId = stripeConnectAccountId('acct_1');
  const row = { id, stripeConnectAccountId: accountId, stripeConnectRequirementsDue: null };
  let prisma: DeepMockProxy<PrismaService>;
  let db: AthleteDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new AthleteDb(prisma);
  });

  describe('setStripeConnectAccountIdIfUnset', () => {
    describe('when no account id is stored yet', () => {
      it('writes only where the id is null and returns the row', async () => {
        prisma.athlete.updateMany.mockResolvedValue({ count: 1 });
        prisma.athlete.findUnique.mockResolvedValue(row as never);

        expect(await db.setStripeConnectAccountIdIfUnset(id, accountId)).toEqual(row);
        expect(prisma.athlete.updateMany).toHaveBeenCalledWith({
          where: { id, stripeConnectAccountId: null },
          data: { stripeConnectAccountId: accountId },
        });
      });
    });

    describe('when an account id is already stored', () => {
      it('returns null without reading the row', async () => {
        prisma.athlete.updateMany.mockResolvedValue({ count: 0 });

        expect(await db.setStripeConnectAccountIdIfUnset(id, accountId)).toBeNull();
        expect(prisma.athlete.findUnique).not.toHaveBeenCalled();
      });
    });
  });

  describe('setStripeConnectAccountIdIfUnset when the account id belongs to another athlete', () => {
    it('returns null', async () => {
      prisma.athlete.updateMany.mockRejectedValue(prismaError('P2002'));

      expect(await db.setStripeConnectAccountIdIfUnset(id, accountId)).toBeNull();
    });
  });

  describe('findByStripeConnectAccountId', () => {
    it('queries by account id', async () => {
      prisma.athlete.findUnique.mockResolvedValue(row as never);

      expect(await db.findByStripeConnectAccountId(accountId)).toEqual(row);
      expect(prisma.athlete.findUnique).toHaveBeenCalledWith({ where: { stripeConnectAccountId: accountId } });
    });

    describe('when no athlete matches', () => {
      it('returns null', async () => {
        prisma.athlete.findUnique.mockResolvedValue(null);

        expect(await db.findByStripeConnectAccountId(accountId)).toBeNull();
      });
    });
  });

  describe('updateConnectReadiness', () => {
    const syncedAt = new Date('2026-11-02T10:00:00Z');
    const readiness = {
      detailsSubmitted: true,
      payoutsEnabled: false,
      requirementsDue: ['external_account'],
      syncedAt,
    };

    it('writes only when the stored sync time is null or older', async () => {
      prisma.athlete.updateMany.mockResolvedValue({ count: 1 });

      await db.updateConnectReadiness(id, readiness);

      expect(prisma.athlete.updateMany).toHaveBeenCalledWith({
        where: { id, OR: [{ stripeConnectSyncedAt: null }, { stripeConnectSyncedAt: { lt: syncedAt } }] },
        data: {
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: false,
          stripeConnectRequirementsDue: ['external_account'],
          stripeConnectSyncedAt: syncedAt,
        },
      });
    });

    describe('when a row was updated', () => {
      it('returns true', async () => {
        prisma.athlete.updateMany.mockResolvedValue({ count: 1 });

        expect(await db.updateConnectReadiness(id, readiness)).toBe(true);
      });
    });

    describe('when no row matched', () => {
      it('returns false', async () => {
        prisma.athlete.updateMany.mockResolvedValue({ count: 0 });

        expect(await db.updateConnectReadiness(id, readiness)).toBe(false);
      });
    });
  });
});
