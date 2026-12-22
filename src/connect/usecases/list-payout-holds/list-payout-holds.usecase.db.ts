import { Injectable } from '@nestjs/common';
import type { AuctionOutcome, AuctionStatus } from '@prisma/client';
import { athleteId as toAthleteId, raceEntryId, type AthleteId, type RaceEntryId } from '../../../common/ids';
import { stripeConnectAccountId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';
import type { ConnectReadiness } from '../../connect-status';
import { NOT_PAYOUT_READY_ATHLETE } from '../../not-payout-ready-athlete';
import { approvedAwaitingPayout, heldBeforeOpen } from '../../payout-hold-filters';

export type HeldAuctionRow = {
  status: AuctionStatus;
  outcome: AuctionOutcome | null;
  openAt: Date;
  closeAt: Date;
  reviewedAt: Date | null;
};

export type HeldEntryRow = {
  raceEntryId: RaceEntryId;
  raceName: string;
  raceDate: Date;
  auctions: HeldAuctionRow[];
};

@Injectable()
export class ListPayoutHoldsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async loadReadiness(athleteId: AthleteId): Promise<ConnectReadiness | null> {
    const athlete = await this.prisma.athlete.findUnique({
      where: { id: athleteId },
      select: { stripeConnectAccountId: true, stripeConnectDetailsSubmitted: true, stripeConnectPayoutsEnabled: true },
    });

    if (!athlete) {
      return null;
    }

    return {
      stripeConnectAccountId:
        athlete.stripeConnectAccountId == null ? null : stripeConnectAccountId(athlete.stripeConnectAccountId),
      stripeConnectDetailsSubmitted: athlete.stripeConnectDetailsSubmitted,
      stripeConnectPayoutsEnabled: athlete.stripeConnectPayoutsEnabled,
    };
  }

  async findHeldEntries(athleteId: AthleteId, now: Date): Promise<HeldEntryRow[]> {
    const held = { OR: [heldBeforeOpen(now), approvedAwaitingPayout()] };
    const entries = await this.prisma.raceEntry.findMany({
      where: {
        athleteId,
        athlete: { isBanned: false, OR: [...NOT_PAYOUT_READY_ATHLETE] },
        auctions: { some: held },
      },
      select: {
        id: true,
        raceDate: true,
        race: { select: { name: true } },
        auctions: {
          where: held,
          select: {
            status: true,
            outcome: true,
            openAt: true,
            closeAt: true,
            sponsorshipProof: { select: { reviewedAt: true } },
          },
        },
      },
      orderBy: { id: 'asc' },
    });

    return entries.map((entry) => ({
      raceEntryId: raceEntryId(entry.id),
      raceName: entry.race.name,
      raceDate: entry.raceDate,
      auctions: entry.auctions.map((auction) => ({
        status: auction.status,
        outcome: auction.outcome,
        openAt: auction.openAt,
        closeAt: auction.closeAt,
        reviewedAt: auction.sponsorshipProof?.reviewedAt ?? null,
      })),
    }));
  }
}
