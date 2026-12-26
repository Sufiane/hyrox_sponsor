import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { PublicAthletesDb } from './public-athletes.db';

describe('PublicAthletesDb', () => {
  const id = athleteId('athlete-1');
  let prisma: DeepMockProxy<PrismaService>;
  let db: PublicAthletesDb;

  function entryRow(overrides: Record<string, unknown> = {}): never {
    return {
      raceId: 'race-1',
      division: 'SINGLE_OPEN_MEN',
      race: {
        name: 'Hyrox Chicago',
        location: 'Chicago',
        date: new Date('2026-09-01T10:00:00Z'),
        timezone: 'America/Chicago',
      },
      raceResult: null,
      ...overrides,
    } as never;
  }

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new PublicAthletesDb(prisma);
  });

  describe('findProfile', () => {
    describe('when the athlete does not exist', () => {
      beforeEach(() => {
        prisma.athlete.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.findProfile(id, 51)).resolves.toBeNull();
      });

      it('does not query entries', async () => {
        await db.findProfile(id, 51);

        expect(prisma.raceEntry.findMany).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is banned', () => {
      beforeEach(() => {
        prisma.athlete.findUnique.mockResolvedValue({
          name: 'Sam Kowalski',
          isBanned: true,
          lifetimeSponsorshipCents: 0,
        } as never);
      });

      it('returns null', async () => {
        await expect(db.findProfile(id, 51)).resolves.toBeNull();
      });

      it('does not query entries', async () => {
        await db.findProfile(id, 51);

        expect(prisma.raceEntry.findMany).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete is public', () => {
      beforeEach(() => {
        prisma.athlete.findUnique.mockResolvedValue({
          name: 'Sam Kowalski',
          country: 'ES',
          countryPublic: true,
          isBanned: false,
          lifetimeSponsorshipCents: 1_250_000,
        } as never);
        prisma.raceEntry.findMany.mockResolvedValue([entryRow()]);
      });

      it('selects only the athlete fields it needs', async () => {
        await db.findProfile(id, 51);

        expect(prisma.athlete.findUnique).toHaveBeenCalledWith({
          where: { id },
          select: { name: true, country: true, countryPublic: true, isBanned: true, lifetimeSponsorshipCents: true },
        });
      });

      it('queries verified entries of the athlete, newest first, with the limit', async () => {
        await db.findProfile(id, 51);

        expect(prisma.raceEntry.findMany).toHaveBeenCalledWith({
          where: { verificationStatus: 'VERIFIED', athlete: { isBanned: false }, athleteId: id },
          orderBy: [{ race: { date: 'desc' } }, { id: 'desc' }],
          take: 51,
          select: {
            raceId: true,
            division: true,
            race: { select: { name: true, location: true, date: true, timezone: true } },
            raceResult: { select: { status: true, finishTimeSeconds: true } },
          },
        });
      });

      it('returns the name, total and mapped entries', async () => {
        await expect(db.findProfile(id, 51)).resolves.toEqual({
          name: 'Sam Kowalski',
          country: 'ES',
          lifetimeSponsorshipCents: 1_250_000,
          entries: [
            {
              raceId: 'race-1',
              raceName: 'Hyrox Chicago',
              location: 'Chicago',
              date: new Date('2026-09-01T10:00:00Z'),
              timezone: 'America/Chicago',
              division: 'SINGLE_OPEN_MEN',
              result: null,
            },
          ],
        });
      });

      describe('when the athlete has a country but did not opt in', () => {
        beforeEach(() => {
          prisma.athlete.findUnique.mockResolvedValue({
            name: 'Sam Kowalski',
            country: 'ES',
            countryPublic: false,
            isBanned: false,
            lifetimeSponsorshipCents: 0,
          } as never);
        });

        it('hides the country', async () => {
          const profile = await db.findProfile(id, 51);

          expect(profile?.country).toBeNull();
        });
      });

      describe('when an entry has a verified result', () => {
        beforeEach(() => {
          prisma.raceEntry.findMany.mockResolvedValue([
            entryRow({ raceResult: { status: 'VERIFIED', finishTimeSeconds: 4_321 } }),
          ]);
        });

        it('maps it as verified', async () => {
          const profile = await db.findProfile(id, 51);

          expect(profile?.entries[0].result).toEqual({ finishTimeSeconds: 4_321, verified: true });
        });
      });

      describe('when an entry has a pending result', () => {
        beforeEach(() => {
          prisma.raceEntry.findMany.mockResolvedValue([
            entryRow({ raceResult: { status: 'PENDING', finishTimeSeconds: 4_321 } }),
          ]);
        });

        it('maps it as unverified', async () => {
          const profile = await db.findProfile(id, 51);

          expect(profile?.entries[0].result).toEqual({ finishTimeSeconds: 4_321, verified: false });
        });
      });

      describe('when an entry has a rejected result', () => {
        beforeEach(() => {
          prisma.raceEntry.findMany.mockResolvedValue([
            entryRow({ raceResult: { status: 'REJECTED', finishTimeSeconds: 4_321 } }),
          ]);
        });

        it('maps it to no result', async () => {
          const profile = await db.findProfile(id, 51);

          expect(profile?.entries[0].result).toBeNull();
        });
      });
    });
  });
});
