import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { RaceId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { StaffRaceDb } from './staff-race.db';

describe('StaffRaceDb', () => {
  const id = 'race-1' as RaceId;
  let prisma: DeepMockProxy<PrismaService>;
  let db: StaffRaceDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new StaffRaceDb(prisma);
  });

  describe('list', () => {
    describe('when archived races are excluded', () => {
      it('filters on archivedAt null, newest first', async () => {
        await db.list(false);

        expect(prisma.race.findMany).toHaveBeenCalledWith({
          where: { archivedAt: null },
          orderBy: [{ date: 'desc' }, { id: 'asc' }],
        });
      });
    });

    describe('when archived races are included', () => {
      it('applies no filter', async () => {
        await db.list(true);

        expect(prisma.race.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: {} }));
      });
    });
  });

  describe('countEntries', () => {
    it('counts entries of the race', async () => {
      prisma.raceEntry.count.mockResolvedValue(3);

      await expect(db.countEntries(id)).resolves.toBe(3);
      expect(prisma.raceEntry.count).toHaveBeenCalledWith({ where: { raceId: id } });
    });
  });

  describe('countEntriesOutsideDivisions', () => {
    it('counts entries whose division is not in the list', async () => {
      prisma.raceEntry.count.mockResolvedValue(1);

      await expect(db.countEntriesOutsideDivisions(id, ['RELAY_MIXED'])).resolves.toBe(1);
      expect(prisma.raceEntry.count).toHaveBeenCalledWith({
        where: { raceId: id, division: { notIn: ['RELAY_MIXED'] } },
      });
    });
  });

  describe.each([
    ['create', (): Promise<unknown> => db.create({} as never), (): unknown => prisma.race.create],
    ['update', (): Promise<unknown> => db.update(id, {}), (): unknown => prisma.race.update],
  ])('%s', (_name, run, spy) => {
    describe('when the unique key is violated', () => {
      it('returns null', async () => {
        vi.mocked(spy() as never as () => Promise<unknown>).mockRejectedValue({ code: 'P2002' });

        await expect(run()).resolves.toBeNull();
      });
    });

    describe('when another error occurs', () => {
      it('rethrows it', async () => {
        vi.mocked(spy() as never as () => Promise<unknown>).mockRejectedValue(new Error('boom'));

        await expect(run()).rejects.toThrow('boom');
      });
    });
  });

  describe('setArchivedAt', () => {
    it('writes the timestamp', async () => {
      const archivedAt = new Date('2027-01-02T00:00:00Z');

      await db.setArchivedAt(id, archivedAt);

      expect(prisma.race.update).toHaveBeenCalledWith({ where: { id }, data: { archivedAt } });
    });
  });
});
