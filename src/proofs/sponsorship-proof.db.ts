import { Injectable } from '@nestjs/common';
import type { BodyZone } from '@prisma/client';
import { SponsorshipProof } from '@prisma/client';
import type { AthleteId, AuctionId } from '../common/ids';
import type { SponsorshipProofStatusCode } from '../common/sponsorship-proof-status';
import { PrismaService } from '../prisma/prisma.service';

export type OwnProofRecord = {
  auctionId: AuctionId;
  zone: BodyZone;
  raceName: string;
  raceDate: Date;
  proofDeadlineAt: Date;
  proof: {
    status: SponsorshipProofStatusCode;
    kind: 'PHOTO' | 'VIDEO';
    submittedAt: Date;
    rejectionReason: string | null;
  } | null;
};

@Injectable()
export class SponsorshipProofDb {
  constructor(private readonly prisma: PrismaService) {}

  findByAuctionId(auctionId: AuctionId): Promise<SponsorshipProof | null> {
    return this.prisma.sponsorshipProof.findUnique({ where: { auctionId } });
  }

  async listOwnAwaiting(athleteId: AthleteId, limit: number): Promise<OwnProofRecord[]> {
    const auctions = await this.prisma.auction.findMany({
      where: { outcome: 'AWAITING_PROOF', proofDeadlineAt: { not: null }, raceEntry: { athleteId } },
      orderBy: [{ proofDeadlineAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: {
        id: true,
        zone: true,
        proofDeadlineAt: true,
        raceEntry: { select: { raceDate: true, race: { select: { name: true } } } },
        sponsorshipProof: { select: { reviewStatus: true, mediaKind: true, submittedAt: true, rejectionReason: true } },
      },
    });

    return auctions.flatMap((auction) => {
      if (auction.proofDeadlineAt == null) {
        return [];
      }

      return [
        {
          auctionId: auction.id as AuctionId,
          zone: auction.zone,
          raceName: auction.raceEntry.race.name,
          raceDate: auction.raceEntry.raceDate,
          proofDeadlineAt: auction.proofDeadlineAt,
          proof:
            auction.sponsorshipProof == null
              ? null
              : {
                  status: auction.sponsorshipProof.reviewStatus,
                  kind: auction.sponsorshipProof.mediaKind,
                  submittedAt: auction.sponsorshipProof.submittedAt,
                  rejectionReason: auction.sponsorshipProof.rejectionReason,
                },
        },
      ];
    });
  }

  async findExpirable(now: Date, after: AuctionId | null, take: number): Promise<AuctionId[]> {
    const auctions = await this.prisma.auction.findMany({
      where: {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: { lte: now },
        OR: [{ sponsorshipProof: { is: null } }, { sponsorshipProof: { reviewStatus: 'REJECTED' } }],
        ...(after === null ? {} : { id: { gt: after } }),
      },
      orderBy: { id: 'asc' },
      take,
      select: { id: true },
    });

    return auctions.map((auction) => auction.id as AuctionId);
  }
}
