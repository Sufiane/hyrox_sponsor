import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { AthleteId, AuctionId } from '../common/ids';
import type { PrismaService } from '../prisma/prisma.service';
import { sponsorshipProofKey } from '../common/sponsorship-proof-key';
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
    it('scopes to the athlete awaiting or approved proof ordered by deadline', async () => {
      prisma.auction.findMany.mockResolvedValue([]);

      await db.listOwnAwaiting('a1' as AthleteId, 50);

      expect(prisma.auction.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            outcome: { in: ['AWAITING_PROOF', 'PROOF_APPROVED'] },
            proofDeadlineAt: { not: null },
            raceEntry: { athleteId: 'a1' },
          },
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

  describe('listAwaitingReview', () => {
    const mediaKey = 'sponsorship-proofs/au1/123e4567-e89b-12d3-a456-426614174000.jpg';
    const row = {
      auctionId: 'au1',
      mediaKey,
      mediaKind: 'PHOTO',
      contentType: 'image/jpeg',
      sizeBytes: 10,
      submittedAt: at,
      auction: {
        zone: 'LEFT_PEC',
        proofDeadlineAt: at,
        raceEntry: {
          bibNumber: '1234',
          raceDate: at,
          athlete: { id: 'a1', name: 'Ann' },
          race: { name: 'Hyrox Chicago' },
        },
      },
    };

    it('queries pending proofs of awaiting auctions oldest first', async () => {
      prisma.sponsorshipProof.findMany.mockResolvedValue([]);

      await db.listAwaitingReview(50);

      expect(prisma.sponsorshipProof.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { reviewStatus: 'PENDING', auction: { outcome: 'AWAITING_PROOF', proofDeadlineAt: { not: null } } },
          orderBy: [{ submittedAt: 'asc' }, { id: 'asc' }],
          take: 50,
        }),
      );
    });

    describe('when a proof is returned', () => {
      it('maps it to a branded record', async () => {
        prisma.sponsorshipProof.findMany.mockResolvedValue([row] as never);

        await expect(db.listAwaitingReview(50)).resolves.toEqual([
          {
            auctionId: 'au1',
            athleteId: 'a1',
            athleteName: 'Ann',
            raceName: 'Hyrox Chicago',
            raceDate: at,
            zone: 'LEFT_PEC',
            bibNumber: '1234',
            mediaKey: sponsorshipProofKey(mediaKey),
            mediaKind: 'PHOTO',
            contentType: 'image/jpeg',
            sizeBytes: 10,
            submittedAt: at,
            proofDeadlineAt: at,
          },
        ]);
      });
    });

    describe('when the entry has no bib number', () => {
      it('maps bibNumber to null', async () => {
        const noBib = { ...row, auction: { ...row.auction, raceEntry: { ...row.auction.raceEntry, bibNumber: null } } };

        prisma.sponsorshipProof.findMany.mockResolvedValue([noBib] as never);

        const [item] = await db.listAwaitingReview(50);

        expect(item.bibNumber).toBeNull();
      });
    });

    describe('when the auction has no proof deadline', () => {
      it('skips the row', async () => {
        const noDeadline = { ...row, auction: { ...row.auction, proofDeadlineAt: null } };

        prisma.sponsorshipProof.findMany.mockResolvedValue([noDeadline] as never);

        await expect(db.listAwaitingReview(50)).resolves.toEqual([]);
      });
    });
  });

  describe('countAwaitingReview', () => {
    it('counts with the same filter as the list', async () => {
      prisma.sponsorshipProof.count.mockResolvedValue(7);

      await expect(db.countAwaitingReview()).resolves.toBe(7);
      expect(prisma.sponsorshipProof.count).toHaveBeenCalledWith({
        where: { reviewStatus: 'PENDING', auction: { outcome: 'AWAITING_PROOF', proofDeadlineAt: { not: null } } },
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
