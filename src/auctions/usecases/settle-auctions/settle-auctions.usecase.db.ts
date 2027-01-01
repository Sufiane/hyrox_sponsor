import { Injectable } from '@nestjs/common';
import type { AuctionOutcome, AuctionStatus, Prisma } from '@prisma/client';
import { recordBidderStrike } from '../../../bidders/bidder-strike-recorder.db';
import { BidderStrikeConfig } from '../../../bidders/bidder-strike.config';
import type { BidderStrikeReason } from '../../../common/bidder-strike-reason';
import { InvalidValueError } from '../../../common/domain-error';
import { normalizeEmail } from '../../../common/email';
import {
  athleteId as toAthleteId,
  auctionId as toAuctionId,
  bidderId as toBidderId,
  bidId as toBidId,
  type AuctionId,
  type BidderId,
  type BidId,
} from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import {
  stripeConnectAccountId,
  stripeCustomerId,
  stripePaymentIntentId,
  stripePaymentMethodId,
  type StripeCustomerId,
  type StripePaymentIntentId,
  type StripePaymentMethodId,
} from '../../../common/stripe-ids';
import { connectStatus } from '../../../connect/connect-status';
import { PrismaService } from '../../../prisma/prisma.service';
import type { NotificationContext } from './notification-context';

export type WinningBid = { bidId: BidId; bidderId: BidderId; amountCents: Cents };
export type SavedCard = { customerId: StripeCustomerId; paymentMethodId: StripePaymentMethodId };
export type WinnerHold = { paymentIntentId: StripePaymentIntentId; amountCents: Cents; captureBefore: Date | null };
export type StaleHold = { bidId: BidId; paymentIntentId: StripePaymentIntentId; amountCents: Cents };
export type Settlement = {
  auctionId: AuctionId;
  raceDate: Date;
  attempt: number;
  winner: WinningBid | null;
  card: SavedCard | null;
  pinnedCard: SavedCard | null;
  hold: WinnerHold | null;
  staleHolds: StaleHold[];
};
export type PaidSettlement = {
  auctionId: AuctionId;
  bidId: BidId;
  paymentIntentId: StripePaymentIntentId;
  amountCents: Cents;
  proofDeadlineAt: Date;
};
export type ActionRequiredSettlement = {
  auctionId: AuctionId;
  paymentIntentId: StripePaymentIntentId;
  deadlineAt: Date;
};
export type BidderStrikeCharge = { bidderId: BidderId; reason: BidderStrikeReason };
export type FailedSettlement = {
  auctionId: AuctionId;
  failedBidId: BidId | null;
  failedCharge: StaleHold | null;
  strike?: BidderStrikeCharge;
};
export type FallbackCandidate = { bidId: BidId; bidderId: BidderId; amountCents: Cents };
export type FallbackLookup = { candidate: FallbackCandidate | null; failedAttempts: number };
export type HandOver = {
  auctionId: AuctionId;
  failedBidId: BidId;
  failedCharge: StaleHold | null;
  nextBidId: BidId;
  strike?: BidderStrikeCharge;
};

export type LeaseState = { status: AuctionStatus; outcome: AuctionOutcome; settlementClaimedAt: Date | null };

export type HandOverResult = 'handed_over' | 'conflict' | 'candidate_unavailable';

class Rollback extends Error {
  constructor(readonly counts: HandOverCounts | null = null) {
    super('rollback');
  }
}

type HandOverCounts = { failed: number; promoted: number; auction: number };

function handOverResult(counts: HandOverCounts): HandOverResult {
  if (counts.failed !== 1 || counts.auction !== 1) {
    return 'conflict';
  }

  return counts.promoted === 1 ? 'handed_over' : 'candidate_unavailable';
}

const settleableOutcomes: AuctionOutcome[] = ['PAYMENT_PENDING', 'PAYMENT_ACTION_REQUIRED'];

const settlementSelect = {
  id: true,
  settlementAttempts: true,
  raceEntry: { select: { raceDate: true } },
  bids: {
    where: { status: { in: ['WON', 'LOST'] } },
    select: {
      id: true,
      bidderId: true,
      amountCents: true,
      status: true,
      closeChargePaymentMethodId: true,
      bidder: { select: { stripeCustomerId: true, defaultPaymentMethodId: true } },
      escrowTransactions: {
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 1,
        select: { stripePaymentIntentId: true, type: true, amountCents: true, captureBefore: true },
      },
    },
  },
} satisfies Prisma.AuctionSelect;

const notificationSelect = {
  zone: true,
  proofDeadlineAt: true,
  paymentActionDeadlineAt: true,
  raceEntry: {
    select: {
      raceDate: true,
      athleteId: true,
      race: { select: { name: true, timezone: true } },
      athlete: {
        select: {
          name: true,
          email: true,
          stripeConnectAccountId: true,
          stripeConnectDetailsSubmitted: true,
          stripeConnectPayoutsEnabled: true,
        },
      },
    },
  },
} satisfies Prisma.AuctionSelect;

const notificationBidSelect = {
  amountCents: true,
  bidder: { select: { email: true } },
} satisfies Prisma.BidSelect;

type SettlementBid = Prisma.AuctionGetPayload<{ select: typeof settlementSelect }>['bids'][number];
type LatestEscrow = SettlementBid['escrowTransactions'][number];

function leaseFree(staleBefore: Date): Prisma.AuctionWhereInput {
  return { OR: [{ settlementClaimedAt: null }, { settlementClaimedAt: { lte: staleBefore } }] };
}

function activeAuthorization(bid: SettlementBid): LatestEscrow | null {
  const latest = bid.escrowTransactions[0];

  return latest?.type === 'AUTHORIZED' ? latest : null;
}

function savedCard(bid: SettlementBid): SavedCard | null {
  const { stripeCustomerId: customerId, defaultPaymentMethodId: paymentMethodId } = bid.bidder;

  if (customerId == null || paymentMethodId == null) {
    return null;
  }

  return { customerId: stripeCustomerId(customerId), paymentMethodId: stripePaymentMethodId(paymentMethodId) };
}

function pinnedCard(bid: SettlementBid): SavedCard | null {
  const { stripeCustomerId: customerId } = bid.bidder;
  const paymentMethodId = bid.closeChargePaymentMethodId;

  if (customerId == null || paymentMethodId == null) {
    return null;
  }

  return { customerId: stripeCustomerId(customerId), paymentMethodId: stripePaymentMethodId(paymentMethodId) };
}

@Injectable()
export class SettleAuctionsUsecaseDb {
  constructor(
    private readonly prisma: PrismaService,
    private readonly strikePolicy: BidderStrikeConfig,
  ) {}

  async findPending(staleBefore: Date, after: AuctionId | null, limit: number): Promise<AuctionId[]> {
    const auctions = await this.prisma.auction.findMany({
      where: {
        status: 'CLOSED',
        outcome: 'PAYMENT_PENDING',
        ...leaseFree(staleBefore),
        ...(after === null ? {} : { id: { gt: after } }),
      },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });

    return auctions.map((auction) => toAuctionId(auction.id));
  }

  async claim(auctionId: AuctionId, now: Date, staleBefore: Date): Promise<boolean> {
    const claimed = await this.prisma.auction.updateMany({
      where: { id: auctionId, status: 'CLOSED', outcome: 'PAYMENT_PENDING', ...leaseFree(staleBefore) },
      data: { settlementClaimedAt: now, settlementAttempts: { increment: 1 } },
    });

    return claimed.count === 1;
  }

  async releaseLease(auctionId: AuctionId): Promise<void> {
    await this.prisma.auction.updateMany({
      where: { id: auctionId, status: 'CLOSED', outcome: 'PAYMENT_PENDING' },
      data: { settlementClaimedAt: null },
    });
  }

  findLeaseState(auctionId: AuctionId): Promise<LeaseState | null> {
    return this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: { status: true, outcome: true, settlementClaimedAt: true },
    });
  }

  async loadSettlement(auctionId: AuctionId): Promise<Settlement | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: settlementSelect,
    });

    if (!auction) {
      return null;
    }

    const won = auction.bids.find((bid) => bid.status === 'WON') ?? null;
    const winnerHold = won === null ? null : activeAuthorization(won);

    return {
      auctionId,
      raceDate: auction.raceEntry.raceDate,
      attempt: auction.settlementAttempts,
      winner:
        won === null
          ? null
          : { bidId: toBidId(won.id), bidderId: toBidderId(won.bidderId), amountCents: cents(won.amountCents) },
      card: won === null ? null : savedCard(won),
      pinnedCard: won === null ? null : pinnedCard(won),
      hold:
        winnerHold === null
          ? null
          : {
              paymentIntentId: stripePaymentIntentId(winnerHold.stripePaymentIntentId),
              amountCents: cents(winnerHold.amountCents),
              captureBefore: winnerHold.captureBefore,
            },
      staleHolds: auction.bids
        .filter((bid) => bid.status === 'LOST')
        .flatMap((bid) => {
          const hold = activeAuthorization(bid);

          return hold === null
            ? []
            : [
                {
                  bidId: toBidId(bid.id),
                  paymentIntentId: stripePaymentIntentId(hold.stripePaymentIntentId),
                  amountCents: cents(hold.amountCents),
                },
              ];
        }),
    };
  }

  async pinCloseChargeCard(bidId: BidId, paymentMethodId: StripePaymentMethodId): Promise<StripePaymentMethodId> {
    const pinned = await this.prisma.bid.updateMany({
      where: { id: bidId, closeChargePaymentMethodId: null },
      data: { closeChargePaymentMethodId: paymentMethodId },
    });

    if (pinned.count === 1) {
      return paymentMethodId;
    }

    const row = await this.prisma.bid.findUnique({
      where: { id: bidId },
      select: { closeChargePaymentMethodId: true },
    });

    if (row === null || row.closeChargePaymentMethodId === null) {
      throw new InvalidValueError('bid_not_found');
    }

    return stripePaymentMethodId(row.closeChargePaymentMethodId);
  }

  markPaid(paid: PaidSettlement): Promise<boolean> {
    return this.prisma.$transaction(async (tx): Promise<boolean> => {
      await tx.escrowTransaction.createMany({
        data: [
          {
            bidId: paid.bidId,
            stripePaymentIntentId: paid.paymentIntentId,
            type: 'CAPTURED',
            amountCents: paid.amountCents,
          },
        ],
        skipDuplicates: true,
      });
      const moved = await tx.auction.updateMany({
        where: { id: paid.auctionId, outcome: { in: settleableOutcomes } },
        data: {
          outcome: 'AWAITING_PROOF',
          proofDeadlineAt: paid.proofDeadlineAt,
          settlementClaimedAt: null,
          paymentActionDeadlineAt: null,
          paymentActionIntentId: null,
        },
      });

      return moved.count === 1;
    });
  }

  async findFallbackCandidate(auctionId: AuctionId, failingBidderId: BidderId): Promise<FallbackLookup> {
    const failedBids = await this.prisma.bid.findMany({
      where: { auctionId, status: 'PAYMENT_FAILED' },
      select: { bidderId: true },
    });
    const latestBids = await this.prisma.bid.findMany({
      where: { auctionId },
      distinct: ['bidderId'],
      orderBy: [{ bidderId: 'asc' }, { placedAt: 'desc' }, { id: 'desc' }],
      select: { bidderId: true, fallbackConsentVersion: true },
    });
    const consentingBidderIds = latestBids
      .filter((bid) => bid.fallbackConsentVersion !== null)
      .map((bid) => bid.bidderId);
    const candidate = await this.prisma.bid.findFirst({
      where: {
        auctionId,
        status: 'LOST',
        fallbackConsentVersion: { not: null },
        bidderId: {
          in: consentingBidderIds,
          notIn: [...failedBids.map((bid) => bid.bidderId), failingBidderId],
        },
        bidder: { stripeCustomerId: { not: null }, defaultPaymentMethodId: { not: null } },
      },
      orderBy: [{ amountCents: 'desc' }, { placedAt: 'asc' }, { id: 'asc' }],
      select: { id: true, bidderId: true, amountCents: true },
    });

    return {
      candidate:
        candidate === null
          ? null
          : {
              bidId: toBidId(candidate.id),
              bidderId: toBidderId(candidate.bidderId),
              amountCents: cents(candidate.amountCents),
            },
      failedAttempts: failedBids.length,
    };
  }

  async handOver(handOver: HandOver): Promise<HandOverResult> {
    try {
      await this.prisma.$transaction(async (tx): Promise<void> => {
        await this.insertFailedEscrow(tx, handOver.failedCharge);
        const failed = await tx.bid.updateMany({
          where: { id: handOver.failedBidId, auctionId: handOver.auctionId, status: 'WON' },
          data: { status: 'PAYMENT_FAILED' },
        });
        const promoted = await tx.bid.updateMany({
          where: { id: handOver.nextBidId, auctionId: handOver.auctionId, status: 'LOST' },
          data: { status: 'WON' },
        });
        const auction = await tx.auction.updateMany({
          where: { id: handOver.auctionId, outcome: { in: settleableOutcomes } },
          data: {
            outcome: 'PAYMENT_PENDING',
            settlementClaimedAt: null,
            settlementAttempts: 0,
            paymentActionDeadlineAt: null,
            paymentActionIntentId: null,
          },
        });
        const counts = { failed: failed.count, promoted: promoted.count, auction: auction.count };

        if (handOverResult(counts) !== 'handed_over') {
          throw new Rollback(counts);
        }

        if (handOver.strike !== undefined) {
          await recordBidderStrike(
            tx,
            { bidderId: handOver.strike.bidderId, auctionId: handOver.auctionId, reason: handOver.strike.reason },
            this.strikePolicy,
          );
        }
      });

      return 'handed_over';
    } catch (error) {
      if (error instanceof Rollback && error.counts !== null) {
        return handOverResult(error.counts);
      }

      throw error;
    }
  }

  async markActionRequired(input: ActionRequiredSettlement): Promise<boolean> {
    const moved = await this.prisma.auction.updateMany({
      where: { id: input.auctionId, status: 'CLOSED', outcome: 'PAYMENT_PENDING' },
      data: {
        outcome: 'PAYMENT_ACTION_REQUIRED',
        paymentActionDeadlineAt: input.deadlineAt,
        paymentActionIntentId: input.paymentIntentId,
        settlementClaimedAt: null,
      },
    });

    return moved.count === 1;
  }

  async markPaymentFailed(failed: FailedSettlement): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx): Promise<void> => {
        await this.insertFailedEscrow(tx, failed.failedCharge);

        const moved = await tx.auction.updateMany({
          where: { id: failed.auctionId, outcome: { in: settleableOutcomes } },
          data: {
            outcome: 'PAYMENT_FAILED',
            settlementClaimedAt: null,
            paymentActionDeadlineAt: null,
            paymentActionIntentId: null,
          },
        });

        if (moved.count !== 1) {
          throw new Rollback();
        }

        if (failed.failedBidId === null) {
          return;
        }

        const flipped = await tx.bid.updateMany({
          where: { id: failed.failedBidId, auctionId: failed.auctionId, status: 'WON' },
          data: { status: 'PAYMENT_FAILED' },
        });

        if (flipped.count !== 1) {
          throw new Rollback();
        }

        if (failed.strike !== undefined) {
          await recordBidderStrike(
            tx,
            { bidderId: failed.strike.bidderId, auctionId: failed.auctionId, reason: failed.strike.reason },
            this.strikePolicy,
          );
        }
      });

      return true;
    } catch (error) {
      if (error instanceof Rollback) {
        return false;
      }

      throw error;
    }
  }

  private async insertFailedEscrow(tx: Prisma.TransactionClient, failedCharge: StaleHold | null): Promise<void> {
    if (failedCharge === null) {
      return;
    }

    await tx.escrowTransaction.createMany({
      data: [
        {
          bidId: failedCharge.bidId,
          stripePaymentIntentId: failedCharge.paymentIntentId,
          type: 'FAILED',
          amountCents: failedCharge.amountCents,
        },
      ],
      skipDuplicates: true,
    });
  }

  async loadNotificationContext(auctionId: AuctionId, bidId: BidId): Promise<NotificationContext | null> {
    const auction = await this.prisma.auction.findUnique({
      where: { id: auctionId },
      select: {
        ...notificationSelect,
        bids: { where: { id: bidId }, take: 1, select: notificationBidSelect },
        _count: { select: { bids: { where: { status: 'PAYMENT_FAILED', id: { not: bidId } } } } },
      },
    });
    const bid = auction?.bids[0];

    if (!auction || bid === undefined) {
      return null;
    }

    const connectAccountId = auction.raceEntry.athlete.stripeConnectAccountId;

    return {
      auctionId,
      bidId,
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      raceTimezone: auction.raceEntry.race.timezone,
      raceDate: auction.raceEntry.raceDate,
      proofDeadlineAt: auction.proofDeadlineAt,
      actionDeadlineAt: auction.paymentActionDeadlineAt,
      recoveryLink: null,
      amountCents: cents(bid.amountCents),
      athlete: { name: auction.raceEntry.athlete.name, email: normalizeEmail(auction.raceEntry.athlete.email) },
      athleteId: toAthleteId(auction.raceEntry.athleteId),
      payoutStatus: connectStatus({
        stripeConnectAccountId: connectAccountId == null ? null : stripeConnectAccountId(connectAccountId),
        stripeConnectDetailsSubmitted: auction.raceEntry.athlete.stripeConnectDetailsSubmitted,
        stripeConnectPayoutsEnabled: auction.raceEntry.athlete.stripeConnectPayoutsEnabled,
      }),
      bidderEmail: normalizeEmail(bid.bidder.email),
      isFallback: auction._count.bids > 0,
    };
  }
}
