import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId, type RaceEntryId } from '../../../common/ids';
import { NOT_PAYOUT_READY_ATHLETE } from '../../../connect/not-payout-ready-athlete';
import { PrismaService } from '../../../prisma/prisma.service';
import type { BlockedTarget } from './blocked-payouts-notifier';
import { PAYOUT_REMINDER_SCHEDULE_MILLIS } from './payout-reminder-schedule';

const BLOCKED_ATHLETE = { isBanned: false, emailVerifiedAt: { not: null }, OR: [...NOT_PAYOUT_READY_ATHLETE] };

function blockedApproved(approvedBefore?: Date): Prisma.AuctionWhereInput {
  return {
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    sponsorshipProof: { reviewedAt: approvedBefore === undefined ? { not: null } : { lte: approvedBefore } },
  };
}

@Injectable()
export class NotifyBlockedPayoutsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findDue(now: Date, after: RaceEntryId | null, limit: number): Promise<BlockedTarget[]> {
    const entries = await this.prisma.raceEntry.findMany({
      where: {
        athlete: BLOCKED_ATHLETE,
        OR: PAYOUT_REMINDER_SCHEDULE_MILLIS.map((offset, sent) => ({
          payoutRemindersSent: sent,
          auctions: { some: blockedApproved(new Date(now.getTime() - offset)) },
        })),
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: {
        id: true,
        payoutRemindersSent: true,
        race: { select: { name: true } },
        athlete: { select: { name: true, email: true } },
        auctions: { where: blockedApproved(), select: { sponsorshipProof: { select: { reviewedAt: true } } } },
      },
      orderBy: { id: 'asc' },
      take: limit,
    });

    return entries.map((entry) => {
      const approvedAt = entry.auctions.flatMap((auction) => auction.sponsorshipProof?.reviewedAt ?? []);

      return {
        raceEntryId: raceEntryId(entry.id),
        raceName: entry.race.name,
        athlete: {
          name: entry.athlete.name,
          email: normalizeEmail(entry.athlete.email),
        },
        sent: entry.payoutRemindersSent,
        approvedAt,
        waitingCount: approvedAt.length,
      };
    });
  }

  async claim(id: RaceEntryId, expectedSent: number, newSent: number): Promise<boolean> {
    const claimed = await this.prisma.raceEntry.updateMany({
      where: {
        id,
        payoutRemindersSent: expectedSent,
        athlete: BLOCKED_ATHLETE,
        auctions: { some: blockedApproved() },
      },
      data: { payoutRemindersSent: newSent },
    });

    return claimed.count === 1;
  }
}
