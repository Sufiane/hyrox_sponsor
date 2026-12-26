import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { CountryCode } from '../common/country-code';
import type { AthleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { AthleteProfileDb } from './athlete-profile.db';

describe('AthleteProfileDb', () => {
  const id = 'athlete-1' as AthleteId;
  let prisma: DeepMockProxy<PrismaService>;
  let db: AthleteProfileDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new AthleteProfileDb(prisma);
  });

  describe('findSettings', () => {
    describe('when the athlete exists', () => {
      beforeEach(() => {
        prisma.athlete.findUnique.mockResolvedValue({ country: 'ES', countryPublic: true } as never);
      });

      it('selects only the two profile columns', async () => {
        await db.findSettings(id);

        expect(prisma.athlete.findUnique).toHaveBeenCalledWith({
          where: { id },
          select: { country: true, countryPublic: true },
        });
      });

      it('returns the branded country and the flag', async () => {
        await expect(db.findSettings(id)).resolves.toEqual({ country: 'ES', countryPublic: true });
      });
    });

    describe('when the stored code is unknown', () => {
      it('reads the country as null', async () => {
        prisma.athlete.findUnique.mockResolvedValue({ country: 'ZZ', countryPublic: false } as never);

        await expect(db.findSettings(id)).resolves.toEqual({ country: null, countryPublic: false });
      });
    });

    describe('when the athlete is missing', () => {
      it('returns null', async () => {
        prisma.athlete.findUnique.mockResolvedValue(null);

        await expect(db.findSettings(id)).resolves.toBeNull();
      });
    });
  });

  describe('updateSettings', () => {
    const data = { country: 'FR' as CountryCode, countryPublic: true };

    describe('when the athlete exists', () => {
      beforeEach(() => {
        prisma.athlete.updateMany.mockResolvedValue({ count: 1 });
        prisma.athlete.findUnique.mockResolvedValue({ country: 'FR', countryPublic: true } as never);
      });

      it('updates by id and reads the state back', async () => {
        await expect(db.updateSettings(id, data)).resolves.toEqual({ country: 'FR', countryPublic: true });
        expect(prisma.athlete.updateMany).toHaveBeenCalledWith({
          where: { id },
          data: { country: 'FR', countryPublic: true },
        });
      });
    });

    describe('when the athlete is missing', () => {
      it('returns null without reading back', async () => {
        prisma.athlete.updateMany.mockResolvedValue({ count: 0 });

        await expect(db.updateSettings(id, data)).resolves.toBeNull();
        expect(prisma.athlete.findUnique).not.toHaveBeenCalled();
      });
    });
  });
});
