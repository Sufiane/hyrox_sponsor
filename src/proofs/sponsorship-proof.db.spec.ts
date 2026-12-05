import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteId, AuctionId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { SponsorshipProofDb } from './sponsorship-proof.db';

const at = new Date('2026-10-03T12:00:00Z');

describe('SponsorshipProofDb', () => {
  let prisma: DeepMockProxy<PrismaService>;
  let db: SponsorshipProofDb;

  beforeEach(() => {
    prisma = mockDeep<PrismaService>();
    db = new SponsorshipProofDb(prisma);
  });

  describe('listOwnAwaiting', () => {
    it('scopes to the athlete awaiting proof ordered by deadline', async () => {
      prisma.auction.findMany.mockResolvedValue([]);

      await db.listOwnAwaiting('a1' as AthleteId, 50);

      expect(prisma.auction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { outcome: 'AWAITING_PROOF', proofDeadlineAt: { not: null }, raceEntry: { athleteId: 'a1' } },
          orderBy: [{ proofDeadlineAt: 'asc' }, { id: 'asc' }],
          take: 50,
        }),
      );
    });

    describe('when an auction has a proof', () => {
      it('maps the status without the media key', async () => {
        prisma.auction.findMany.mockResolvedValue([
          {
            id: 'au1',
            zone: 'LEFT_PEC',
            proofDeadlineAt: at,
            raceEntry: { raceDate: at, race: { name: 'Hyrox Chicago' } },
            sponsorshipProof: {
              reviewStatus: 'REJECTED',
              mediaKind: 'VIDEO',
              submittedAt: at,
              rejectionReason: 'dark',
            },
          },
        ] as never);

        await expect(db.listOwnAwaiting('a1' as AthleteId, 50)).resolves.toEqual([
          {
            auctionId: 'au1',
            zone: 'LEFT_PEC',
            raceName: 'Hyrox Chicago',
            raceDate: at,
            proofDeadlineAt: at,
            proof: { status: 'REJECTED', kind: 'VIDEO', submittedAt: at, rejectionReason: 'dark' },
          },
        ]);
      });
    });

    describe('when an auction has no proof', () => {
      it('maps proof to null', async () => {
        prisma.auction.findMany.mockResolvedValue([
          {
            id: 'au1',
            zone: 'LEFT_PEC',
            proofDeadlineAt: at,
            raceEntry: { raceDate: at, race: { name: 'R' } },
            sponsorshipProof: null,
          },
        ] as never);

        const [item] = await db.listOwnAwaiting('a1' as AthleteId, 50);

        expect(item.proof).toBeNull();
      });
    });
  });

  describe('findExpirable', () => {
    describe('when there is no cursor', () => {
      it('selects past-deadline auctions without a proof or with a rejected one', async () => {
        prisma.auction.findMany.mockResolvedValue([{ id: 'au1' }] as never);

        await expect(db.findExpirable(at, null, 10)).resolves.toEqual(['au1']);

        expect(prisma.auction.findMany).toHaveBeenCalledWith({
          where: {
            outcome: 'AWAITING_PROOF',
            proofDeadlineAt: { lte: at },
            OR: [{ sponsorshipProof: { is: null } }, { sponsorshipProof: { reviewStatus: 'REJECTED' } }],
          },
          orderBy: { id: 'asc' },
          take: 10,
          select: { id: true },
        });
      });
    });

    describe('when a cursor is given', () => {
      it('pages with id greater than the cursor', async () => {
        prisma.auction.findMany.mockResolvedValue([]);

        await db.findExpirable(at, 'au0' as AuctionId, 10);

        expect(prisma.auction.findMany).toHaveBeenCalledWith(
          expect.objectContaining({ where: expect.objectContaining({ id: { gt: 'au0' } }) }),
        );
      });
    });
  });
});
