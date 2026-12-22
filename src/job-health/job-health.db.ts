import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { auctionId } from '../common/ids';
import { NOT_PAYOUT_READY_ATHLETE } from '../connect/not-payout-ready-athlete';
import { heldBeforeOpen } from '../connect/payout-hold-filters';
import { PrismaService } from '../prisma/prisma.service';
import { SAMPLE_SIZE, THRESHOLDS, type Probe, type SignalCode } from './job-health.signals';

type Reference = 'closeAt' | 'updatedAt' | 'proofDeadlineAt' | 'openAt';
type Definition = { where: Prisma.AuctionWhereInput; reference: Reference };

const PROOF_MISSING: Prisma.AuctionWhereInput['OR'] = [
  { sponsorshipProof: { is: null } },
  { sponsorshipProof: { reviewStatus: 'REJECTED' } },
];

function before(now: Date, millis: number): Date {
  return new Date(now.getTime() - millis);
}

function definitions(now: Date): Record<SignalCode, Definition> {
  return {
    auction_close_overdue: {
      where: { status: 'OPEN', closeAt: { lt: before(now, THRESHOLDS.closeOverdueMillis) } },
      reference: 'closeAt',
    },
    settlement_stuck: {
      where: { outcome: 'PAYMENT_PENDING', closeAt: { lt: before(now, THRESHOLDS.settlementStuckMillis) } },
      reference: 'closeAt',
    },
    settlement_attempts_high: {
      where: { outcome: 'PAYMENT_PENDING', settlementAttempts: { gte: THRESHOLDS.attempts } },
      reference: 'updatedAt',
    },
    payment_failed_recent: {
      where: { outcome: 'PAYMENT_FAILED', updatedAt: { gte: before(now, THRESHOLDS.paymentFailedWindowMillis) } },
      reference: 'updatedAt',
    },
    payout_stuck: {
      where: { outcome: 'PROOF_APPROVED', updatedAt: { lt: before(now, THRESHOLDS.payoutStuckMillis) } },
      reference: 'updatedAt',
    },
    payout_attempts_high: {
      where: { outcome: 'PROOF_APPROVED', payoutAttempts: { gte: THRESHOLDS.attempts } },
      reference: 'updatedAt',
    },
    expiry_attempts_high: {
      where: { outcome: 'AWAITING_PROOF', expiryAttempts: { gte: THRESHOLDS.attempts } },
      reference: 'updatedAt',
    },
    expiry_overdue: {
      where: {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: { lt: before(now, THRESHOLDS.expiryOverdueMillis) },
        OR: PROOF_MISSING,
      },
      reference: 'proofDeadlineAt',
    },
    refund_blocked_pending_proof: {
      where: {
        outcome: 'AWAITING_PROOF',
        proofDeadlineAt: { lt: now },
        sponsorshipProof: { reviewStatus: 'PENDING' },
      },
      reference: 'proofDeadlineAt',
    },
    auction_held_payout_gate: {
      where: {
        AND: [heldBeforeOpen(now), { openAt: { lt: before(now, THRESHOLDS.heldByPayoutGateMillis) } }],
        raceEntry: {
          verificationStatus: 'VERIFIED',
          athlete: { isBanned: false, OR: [...NOT_PAYOUT_READY_ATHLETE] },
        },
      },
      reference: 'openAt',
    },
  };
}

@Injectable()
export class JobHealthDb {
  constructor(private readonly prisma: PrismaService) {}

  async probeAll(now: Date): Promise<Record<SignalCode, Probe>> {
    const entries = Object.entries(definitions(now)) as [SignalCode, Definition][];
    const result: Partial<Record<SignalCode, Probe>> = {};

    for (const [code, definition] of entries) {
      result[code] = await this.probe(definition);
    }

    return result as Record<SignalCode, Probe>;
  }

  private async probe(definition: Definition): Promise<Probe> {
    const count = await this.prisma.auction.count({ where: definition.where });
    const rows = await this.prisma.auction.findMany({
      where: definition.where,
      orderBy: { [definition.reference]: 'asc' },
      take: SAMPLE_SIZE,
      select: { id: true, openAt: true, closeAt: true, updatedAt: true, proofDeadlineAt: true },
    });

    return {
      count,
      sample: rows.map((row) => ({
        auctionId: auctionId(row.id),
        since: row[definition.reference] ?? row.updatedAt,
      })),
    };
  }
}
