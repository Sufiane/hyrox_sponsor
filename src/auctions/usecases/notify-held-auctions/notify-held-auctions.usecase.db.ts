import { Injectable } from '@nestjs/common';
import { normalizeEmail } from '../../../common/email';
import { raceEntryId, type RaceEntryId } from '../../../common/ids';
import { UNREADY_NOTIFIABLE_ATHLETE } from '../../../connect/unready-notifiable-athlete';
import { PrismaService } from '../../../prisma/prisma.service';
import type { HeldTarget } from './held-auctions-notifier';

@Injectable()
export class NotifyHeldAuctionsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findHeld(now: Date, after: RaceEntryId | null, limit: number): Promise<HeldTarget[]> {
    const entries = await this.prisma.raceEntry.findMany({
      where: {
        verificationStatus: 'VERIFIED',
        payoutHoldNotifiedAt: null,
        athlete: UNREADY_NOTIFIABLE_ATHLETE,
        auctions: { some: { status: 'SCHEDULED', openAt: { lte: now }, closeAt: { gt: now } } },
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: {
        id: true,
        race: { select: { name: true } },
        athlete: { select: { name: true, email: true } },
      },
      orderBy: { id: 'asc' },
      take: limit,
    });

    return entries.map((entry) => ({
      raceEntryId: raceEntryId(entry.id),
      raceName: entry.race.name,
      athlete: {
        name: entry.athlete.name,
        email: normalizeEmail(entry.athlete.email),
      },
    }));
  }

  async claim(id: RaceEntryId, now: Date): Promise<boolean> {
    const claimed = await this.prisma.raceEntry.updateMany({
      where: { id, verificationStatus: 'VERIFIED', payoutHoldNotifiedAt: null, athlete: UNREADY_NOTIFIABLE_ATHLETE },
      data: { payoutHoldNotifiedAt: now },
    });

    return claimed.count === 1;
  }
}
