import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { PublicAthletesDb } from './public-athletes.db';

describe('PublicAthletesDb', () => {
  const id = athleteId('athlete-1');
  const now = new Date('2026-12-01T00:00:00Z');
  let prisma: DeepMockProxy<PrismaService>;
  let db: PublicAthletesDb;

  function raceRow(date: Date): object {
    return { name: 'Hyrox Chicago', location: 'Chicago', date, timezone: 'America/Chicago' };
  }

  function entryRow(overrides: Record<string, unknown> = {}): never {
    return {
      id: 'entry-1',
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
        await expect(db.findProfile(id, 51, now)).resolves.toBeNull();
      });

      it('does not query entries', async () => {
        await db.findProfile(id, 51, now);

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
        await expect(db.findProfile(id, 51, now)).resolves.toBeNull();
      });

      it('does not query entries', async () => {
        await db.findProfile(id, 51, now);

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
        await db.findProfile(id, 51, now);

        expect(prisma.athlete.findUnique).toHaveBeenCalledWith({
          where: { id },
          select: { name: true, country: true, countryPublic: true, isBanned: true, lifetimeSponsorshipCents: true },
        });
      });

      it('queries verified entries of the athlete, newest first, with the limit', async () => {
        await db.findProfile(id, 51, now);

        expect(prisma.raceEntry.findMany).toHaveBeenCalledWith({
          where: { verificationStatus: 'VERIFIED', athlete: { isBanned: false }, athleteId: id },
          orderBy: [{ race: { date: 'desc' } }, { id: 'desc' }],
          take: 51,
          select: {
            id: true,
            raceId: true,
            division: true,
            race: { select: { name: true, location: true, date: true, timezone: true } },
            raceResult: { select: { status: true, finishTimeSeconds: true } },
          },
        });
      });

      it('returns the name, total and mapped entries', async () => {
        await expect(db.findProfile(id, 51, now)).resolves.toEqual({
          name: 'Sam Kowalski',
          country: 'ES',
          lifetimeSponsorshipCents: 1_250_000,
          entries: [
            {
              raceEntryId: 'entry-1',
              raceId: 'race-1',
              raceName: 'Hyrox Chicago',
              location: 'Chicago',
              date: new Date('2026-09-01T10:00:00Z'),
              timezone: 'America/Chicago',
              division: 'SINGLE_OPEN_MEN',
              result: null,
              auctions: null,
            },
          ],
        });
      });

      describe('when an entry is upcoming', () => {
        beforeEach(() => {
          prisma.raceEntry.findMany.mockResolvedValue([
            entryRow({ id: 'entry-up', race: raceRow(new Date('2027-01-01T10:00:00Z')) }),
            entryRow({ id: 'entry-past' }),
          ]);
          prisma.auction.findMany.mockResolvedValue([
            {
              id: 'auction-1',
              raceEntryId: 'entry-up',
              zone: 'LEFT_PEC',
              status: 'OPEN',
              outcome: 'PENDING',
              currentLeadingBidId: 'bid-1',
            },
            {
              id: 'auction-2',
              raceEntryId: 'entry-up',
              zone: 'ASS',
              status: 'SCHEDULED',
              outcome: 'PENDING',
              currentLeadingBidId: null,
            },
          ] as never);
        });

        it('queries auctions of upcoming entries only, selecting no bid or amount columns', async () => {
          await db.findProfile(id, 51, now);

          expect(prisma.auction.findMany).toHaveBeenCalledWith({
            where: { raceEntryId: { in: ['entry-up'] } },
            select: { id: true, raceEntryId: true, zone: true, status: true, outcome: true, currentLeadingBidId: true },
          });
        });

        it('maps the leader to a boolean on upcoming entries and null on past ones', async () => {
          const profile = await db.findProfile(id, 51, now);

          expect(profile?.entries[0].auctions).toEqual([
            { auctionId: 'auction-1', zone: 'LEFT_PEC', status: 'OPEN', outcome: 'PENDING', hasLeader: true },
            { auctionId: 'auction-2', zone: 'ASS', status: 'SCHEDULED', outcome: 'PENDING', hasLeader: false },
          ]);
          expect(profile?.entries[1].auctions).toBeNull();
        });

        it('carries the entry id', async () => {
          const profile = await db.findProfile(id, 51, now);

          expect(profile?.entries.map((entry) => entry.raceEntryId)).toEqual(['entry-up', 'entry-past']);
        });
      });

      describe('when no entry is upcoming', () => {
        it('does not query auctions', async () => {
          await db.findProfile(id, 51, now);

          expect(prisma.auction.findMany).not.toHaveBeenCalled();
        });
      });

      describe('when an entry races exactly now', () => {
        beforeEach(() => {
          prisma.raceEntry.findMany.mockResolvedValue([entryRow({ race: raceRow(now) })]);
        });

        it('is not upcoming', async () => {
          const profile = await db.findProfile(id, 51, now);

          expect(profile?.entries[0].auctions).toBeNull();
          expect(prisma.auction.findMany).not.toHaveBeenCalled();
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
          const profile = await db.findProfile(id, 51, now);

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
          const profile = await db.findProfile(id, 51, now);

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
          const profile = await db.findProfile(id, 51, now);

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
          const profile = await db.findProfile(id, 51, now);

          expect(profile?.entries[0].result).toBeNull();
        });
      });
    });
  });
});
