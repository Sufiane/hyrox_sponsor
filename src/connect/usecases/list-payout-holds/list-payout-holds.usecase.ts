import { Injectable, Logger } from '@nestjs/common';
import { NotFoundError } from '../../../common/domain-error';
import type { AthleteId } from '../../../common/ids';
import { connectStatus } from '../../connect-status';
import type { PayoutHold, PayoutHoldKind, PayoutHoldsResponse } from '../../dto/payout-holds-response';
import { ListPayoutHoldsUsecaseDb, type HeldAuctionRow, type HeldEntryRow } from './list-payout-holds.usecase.db';

const KIND_ORDER: Record<PayoutHoldKind, number> = { AWAITING_OPEN: 0, AWAITING_PAYOUT: 1 };

function earliest(dates: Date[]): Date {
  return new Date(Math.min(...dates.map((date) => date.getTime())));
}

function openHold(entry: HeldEntryRow, auctions: HeldAuctionRow[]): PayoutHold {
  return {
    kind: 'AWAITING_OPEN',
    raceEntryId: entry.raceEntryId,
    raceName: entry.raceName,
    raceDate: entry.raceDate,
    auctionCount: auctions.length,
    since: earliest(auctions.map((auction) => auction.openAt)),
    deadlineAt: earliest(auctions.map((auction) => auction.closeAt)),
  };
}

function payoutHold(entry: HeldEntryRow, auctions: HeldAuctionRow[]): PayoutHold {
  return {
    kind: 'AWAITING_PAYOUT',
    raceEntryId: entry.raceEntryId,
    raceName: entry.raceName,
    raceDate: entry.raceDate,
    auctionCount: auctions.length,
    since: earliest(auctions.flatMap((auction) => auction.reviewedAt ?? [])),
    deadlineAt: null,
  };
}

function holdsOf(entry: HeldEntryRow): PayoutHold[] {
  const awaitingOpen = entry.auctions.filter((auction) => auction.status === 'SCHEDULED');
  const awaitingPayout = entry.auctions.filter((auction) => auction.outcome === 'PROOF_APPROVED');
  const holds: PayoutHold[] = [];

  if (awaitingOpen.length > 0) {
    holds.push(openHold(entry, awaitingOpen));
  }

  if (awaitingPayout.length > 0) {
    holds.push(payoutHold(entry, awaitingPayout));
  }

  return holds;
}

function byHoldOrder(left: PayoutHold, right: PayoutHold): number {
  return (
    left.since.getTime() - right.since.getTime() ||
    left.raceEntryId.localeCompare(right.raceEntryId) ||
    KIND_ORDER[left.kind] - KIND_ORDER[right.kind]
  );
}

@Injectable()
export class ListPayoutHoldsUsecase {
  private readonly logger = new Logger(ListPayoutHoldsUsecase.name);

  constructor(private readonly db: ListPayoutHoldsUsecaseDb) {}

  async execute(athleteId: AthleteId, now: Date): Promise<PayoutHoldsResponse> {
    const readiness = await this.db.loadReadiness(athleteId);

    if (readiness === null) {
      this.logger.warn(`Athlete ${athleteId} not found`);

      throw new NotFoundError('athlete_not_found');
    }

    const payoutStatus = connectStatus(readiness);

    if (payoutStatus === 'READY') {
      return { payoutStatus, holds: [] };
    }

    const entries = await this.db.findHeldEntries(athleteId, now);

    return { payoutStatus, holds: entries.flatMap(holdsOf).sort(byHoldOrder) };
  }
}
