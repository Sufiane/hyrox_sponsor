import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { athleteId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { StrikeDb } from './strike.db';

describe('StrikeDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: StrikeDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new StrikeDb(prisma);
  });

  describe('findByAthlete', () => {
    it('lists the athlete strikes newest first with brands applied', async () => {
      const createdAt = new Date('2026-12-01T00:00:00Z');
      prisma.strike.findMany.mockResolvedValue([
        {
          id: 'strike-1',
          reason: 'proof_missed_deadline',
          triggeringAuctionId: 'auction-1',
          createdAt,
          reversedAt: null,
        },
        { id: 'strike-2', reason: 'dispute_refunded', triggeringAuctionId: null, createdAt, reversedAt: createdAt },
      ] as never);

      const result = await db.findByAthlete(athleteId('athlete-1'));

      expect(prisma.strike.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { athleteId: 'athlete-1' }, orderBy: { createdAt: 'desc' } }),
      );
      expect(result).toEqual([
        { id: 'strike-1', reason: 'proof_missed_deadline', auctionId: 'auction-1', createdAt, reversedAt: null },
        { id: 'strike-2', reason: 'dispute_refunded', auctionId: null, createdAt, reversedAt: createdAt },
      ]);
    });
  });

  describe('findAthleteSummary', () => {
    describe('when the athlete does not exist', () => {
      it('returns null', async () => {
        prisma.athlete.findUnique.mockResolvedValue(null);

        await expect(db.findAthleteSummary(athleteId('athlete-1'))).resolves.toBeNull();
      });
    });

    describe('when the athlete exists', () => {
      it('returns the ban state', async () => {
        const summary = { isBanned: false, bannedAt: null, banReason: null };
        prisma.athlete.findUnique.mockResolvedValue(summary as never);

        await expect(db.findAthleteSummary(athleteId('athlete-1'))).resolves.toEqual(summary);
      });
    });
  });
});
