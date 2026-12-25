import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { ACTIVE_STRIKE_FILTER } from './strike.db';
import { TrustSignalsDb } from './trust-signals.db';

describe('TrustSignalsDb', () => {
  const id = athleteId('athlete-1');
  let prisma: DeepMockProxy<PrismaService>;
  let db: TrustSignalsDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new TrustSignalsDb(prisma);
  });

  describe('loadSignals', () => {
    describe('when the athlete does not exist', () => {
      beforeEach(() => {
        prisma.athlete.findUnique.mockResolvedValue(null);
      });

      it('returns null', async () => {
        await expect(db.loadSignals(id)).resolves.toBeNull();
      });

      it('issues no counts', async () => {
        await db.loadSignals(id);

        expect(prisma.raceEntry.count).not.toHaveBeenCalled();
        expect(prisma.raceResult.count).not.toHaveBeenCalled();
        expect(prisma.auction.count).not.toHaveBeenCalled();
        expect(prisma.strike.count).not.toHaveBeenCalled();
      });
    });

    describe('when the athlete exists', () => {
      beforeEach(() => {
        prisma.athlete.findUnique.mockResolvedValue({ isBanned: true } as never);
        prisma.raceEntry.count.mockResolvedValue(3);
        prisma.raceResult.count.mockResolvedValue(2);
        prisma.auction.count.mockResolvedValue(4);
        prisma.strike.count.mockResolvedValue(1);
      });

      it('returns the five signals', async () => {
        await expect(db.loadSignals(id)).resolves.toEqual({
          isBanned: true,
          verifiedEntries: 3,
          verifiedResults: 2,
          completedSponsorships: 4,
          activeStrikes: 1,
        });
      });

      it('scopes each count to the athlete', async () => {
        await db.loadSignals(id);

        expect(prisma.raceEntry.count).toHaveBeenCalledWith({
          where: { athleteId: id, verificationStatus: 'VERIFIED' },
        });
        expect(prisma.raceResult.count).toHaveBeenCalledWith({
          where: { status: 'VERIFIED', raceEntry: { athleteId: id } },
        });
        expect(prisma.auction.count).toHaveBeenCalledWith({
          where: { outcome: 'COMPLETED', raceEntry: { athleteId: id } },
        });
        expect(prisma.strike.count).toHaveBeenCalledWith({ where: { athleteId: id, ...ACTIVE_STRIKE_FILTER } });
      });
    });
  });
  describe('loadSignalsBatch', () => {
    describe('when ids are empty', () => {
      it('returns an empty map', async () => {
        await expect(db.loadSignalsBatch([])).resolves.toEqual(new Map());
      });

      it('issues no query', async () => {
        await db.loadSignalsBatch([]);

        expect(prisma.athlete.findMany).not.toHaveBeenCalled();
      });
    });

    describe('when an athlete is missing', () => {
      beforeEach(() => {
        prisma.athlete.findMany.mockResolvedValue([]);
      });

      it('leaves the athlete out of the map', async () => {
        const signals = await db.loadSignalsBatch([id]);

        expect(signals.has(id)).toBe(false);
      });
    });

    describe('when entries carry results and auctions', () => {
      beforeEach(() => {
        prisma.athlete.findMany.mockResolvedValue([
          {
            id,
            isBanned: false,
            raceEntries: [
              { verificationStatus: 'VERIFIED', raceResult: { status: 'VERIFIED' }, auctions: [{ id: 'x' }] },
              {
                verificationStatus: 'PENDING',
                raceResult: { status: 'PENDING' },
                auctions: [{ id: 'y' }, { id: 'z' }],
              },
              { verificationStatus: 'REJECTED', raceResult: null, auctions: [] },
            ],
            strikes: [{ id: 's1' }],
          },
        ] as never);
      });

      it('reduces them to the five signals', async () => {
        const signals = await db.loadSignalsBatch([id]);

        expect(signals.get(id)).toEqual({
          isBanned: false,
          verifiedEntries: 1,
          verifiedResults: 1,
          completedSponsorships: 3,
          activeStrikes: 1,
        });
      });

      it('queries all the ids in one call', async () => {
        await db.loadSignalsBatch([id]);

        expect(prisma.athlete.findMany).toHaveBeenCalledTimes(1);
        expect(prisma.athlete.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: { in: [id] } } }));
      });
    });
  });
});
