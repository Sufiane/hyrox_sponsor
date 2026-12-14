import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { athleteId as toAthleteId, type AthleteId } from '../../../common/ids';
import { stripeConnectAccountId, type StripeConnectAccountId } from '../../../common/stripe-ids';
import { PrismaService } from '../../../prisma/prisma.service';

const RESYNC_GAP_MILLIS = 3_300_000;
const ONE_DAY_MILLIS = 86_400_000;

export type ReadinessCandidate = { athleteId: AthleteId; accountId: StripeConnectAccountId };

@Injectable()
export class ReconcileReadinessUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

  async findStale(now: Date, limit: number, after: AthleteId | null): Promise<ReadinessCandidate[]> {
    const hourAgo = new Date(now.getTime() - RESYNC_GAP_MILLIS);
    const dayAgo = new Date(now.getTime() - ONE_DAY_MILLIS);
    const where: Prisma.AthleteWhereInput = {
      stripeConnectAccountId: { not: null },
      OR: [
        { stripeConnectSyncedAt: null },
        {
          stripeConnectSyncedAt: { lt: hourAgo },
          OR: [{ stripeConnectDetailsSubmitted: false }, { stripeConnectPayoutsEnabled: false }],
        },
        {
          stripeConnectSyncedAt: { lt: dayAgo },
          raceEntries: { some: { auctions: { some: { outcome: 'PROOF_APPROVED' } } } },
        },
      ],
    };

    if (after !== null) {
      where.id = { gt: after };
    }

    const rows = await this.prisma.athlete.findMany({
      where,
      orderBy: { id: 'asc' },
      take: limit,
      select: { id: true, stripeConnectAccountId: true },
    });
    const candidates: ReadinessCandidate[] = [];

    for (const row of rows) {
      if (row.stripeConnectAccountId !== null) {
        candidates.push({
          athleteId: toAthleteId(row.id),
          accountId: stripeConnectAccountId(row.stripeConnectAccountId),
        });
      }
    }

    return candidates;
  }
}
