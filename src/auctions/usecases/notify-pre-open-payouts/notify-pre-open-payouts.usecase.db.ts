import { Injectable } from '@nestjs/common';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId, type RaceEntryId } from '../../../common/ids';
import { UNREADY_NOTIFIABLE_ATHLETE } from '../../../connect/unready-notifiable-athlete';
import { PrismaService } from '../../../prisma/prisma.service';
import { PRE_OPEN_NUDGE_LEAD_MILLIS } from '../../auction-window';
import type { PreOpenTarget } from './pre-open-payouts-notifier';

function openingWindow(now: Date): { status: 'SCHEDULED'; openAt: { gt: Date; lte: Date } } {
  return { status: 'SCHEDULED', openAt: { gt: now, lte: new Date(now.getTime() + PRE_OPEN_NUDGE_LEAD_MILLIS) } };
}

@Injectable()
export class NotifyPreOpenPayoutsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findDue(now: Date, after: RaceEntryId | null, limit: number): Promise<PreOpenTarget[]> {
    const entries = await this.prisma.raceEntry.findMany({
      where: {
        verificationStatus: 'VERIFIED',
        payoutPreOpenNudgedAt: null,
        athlete: UNREADY_NOTIFIABLE_ATHLETE,
        auctions: { some: openingWindow(now) },
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: {
        id: true,
        race: { select: { name: true } },
        athlete: { select: { name: true, email: true } },
        auctions: { where: openingWindow(now), orderBy: { openAt: 'asc' }, take: 1, select: { openAt: true } },
      },
      orderBy: { id: 'asc' },
      take: limit,
    });

    return entries.flatMap((entry) => {
      const [firstAuction] = entry.auctions;

      if (firstAuction === undefined) {
        return [];
      }

      return [
        {
          raceEntryId: raceEntryId(entry.id),
          raceName: entry.race.name,
          athlete: {
            name: entry.athlete.name,
            email: normalizeEmail(entry.athlete.email),
          },
          opensAt: firstAuction.openAt,
        },
      ];
    });
  }

  async claim(id: RaceEntryId, now: Date): Promise<boolean> {
    const claimed = await this.prisma.raceEntry.updateMany({
      where: {
        id,
        verificationStatus: 'VERIFIED',
        payoutPreOpenNudgedAt: null,
        athlete: UNREADY_NOTIFIABLE_ATHLETE,
        auctions: { some: openingWindow(now) },
      },
      data: { payoutPreOpenNudgedAt: now },
    });

    return claimed.count === 1;
  }
}
