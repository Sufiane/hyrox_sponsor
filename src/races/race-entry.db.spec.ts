import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { PrismaService } from '../prisma/prisma.service';
import { RaceEntryDb } from './race-entry.db';

const AWAITING_WHERE = {
  verificationStatus: 'PENDING',
  verificationDocumentKey: { not: null },
  verificationSubmittedAt: { not: null },
};

describe('RaceEntryDb awaiting review', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: RaceEntryDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new RaceEntryDb(prisma);
  });

  describe('listAwaitingReview', () => {
    describe('when entries are pending', () => {
      beforeEach(() => {
        prisma.raceEntry.findMany.mockResolvedValue([
          {
            id: 'entry-1',
            athlete: { id: 'athlete-1', name: 'Ada' },
            race: { id: 'race-1', name: 'Hyrox Paris' },
            raceDate: new Date('2027-03-01T00:00:00Z'),
            division: 'SINGLE_PRO_WOMEN',
            bibNumber: '123',
            verificationDocumentKey: 'race-entries/entry1/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.pdf',
            verificationSubmittedAt: new Date('2026-12-01T00:00:00Z'),
          },
        ] as never);
      });

      it('maps the division onto each item', async () => {
        const items = await db.listAwaitingReview(50);

        expect(items[0]?.division).toBe('SINGLE_PRO_WOMEN');
      });

      it('queries the awaiting-review filter oldest first', async () => {
        await db.listAwaitingReview(50);

        expect(prisma.raceEntry.findMany).toHaveBeenCalledWith(
          expect.objectContaining({ where: AWAITING_WHERE, orderBy: { verificationSubmittedAt: 'asc' }, take: 50 }),
        );
      });
    });
  });

  describe('countAwaitingReview', () => {
    it('counts with the same filter as the list', async () => {
      prisma.raceEntry.count.mockResolvedValue(7);

      expect(await db.countAwaitingReview()).toBe(7);
      expect(prisma.raceEntry.count).toHaveBeenCalledWith({ where: AWAITING_WHERE });
    });
  });
});
