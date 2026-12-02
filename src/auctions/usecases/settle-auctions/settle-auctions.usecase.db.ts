import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { normalizeEmail } from '../../../common/email';
import {
  auctionId as toAuctionId,
  bidderId as toBidderId,
  bidId as toBidId,
  type AuctionId,
  type BidderId,
  type BidId,
} from '../../../common/ids';
import { cents, type Cents } from '../../../common/money';
import {
  stripeCustomerId,
  stripePaymentIntentId,
  stripePaymentMethodId,
  type StripeCustomerId,
  type StripePaymentIntentId,
  type StripePaymentMethodId,
} from '../../../common/stripe-ids';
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
export type FailedSettlement = { auctionId: AuctionId; failedCharge: StaleHold | null };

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
  raceEntry: {
    select: {
      raceDate: true,
      race: { select: { name: true, timezone: true } },
      athlete: { select: { name: true, email: true } },
    },
  },
  bids: {
    where: { status: 'WON' },
    take: 1,
    select: { amountCents: true, bidder: { select: { email: true } } },
  },
} satisfies Prisma.AuctionSelect;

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

@Injectable()
export class SettleAuctionsUsecaseDb {
  constructor(private readonly prisma: PrismaService) {}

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
        where: { id: paid.auctionId, outcome: 'PAYMENT_PENDING' },
        data: { outcome: 'AWAITING_PROOF', proofDeadlineAt: paid.proofDeadlineAt, settlementClaimedAt: null },
      });

      return moved.count === 1;
    });
  }

  markPaymentFailed(failed: FailedSettlement): Promise<boolean> {
    return this.prisma.$transaction(async (tx): Promise<boolean> => {
      if (failed.failedCharge !== null) {
        await tx.escrowTransaction.createMany({
          data: [
            {
              bidId: failed.failedCharge.bidId,
              stripePaymentIntentId: failed.failedCharge.paymentIntentId,
              type: 'FAILED',
              amountCents: failed.failedCharge.amountCents,
            },
          ],
          skipDuplicates: true,
        });
      }

      const moved = await tx.auction.updateMany({
        where: { id: failed.auctionId, outcome: 'PAYMENT_PENDING' },
        data: { outcome: 'PAYMENT_FAILED', settlementClaimedAt: null },
      });

      return moved.count === 1;
    });
  }

  async loadNotificationContext(auctionId: AuctionId): Promise<NotificationContext | null> {
    const auction = await this.prisma.auction.findUnique({ where: { id: auctionId }, select: notificationSelect });
    const won = auction?.bids[0];

    if (!auction || won === undefined) {
      return null;
    }

    return {
      auctionId,
      zone: auction.zone,
      raceName: auction.raceEntry.race.name,
      raceTimezone: auction.raceEntry.race.timezone,
      raceDate: auction.raceEntry.raceDate,
      proofDeadlineAt: auction.proofDeadlineAt,
      amountCents: cents(won.amountCents),
      athlete: { name: auction.raceEntry.athlete.name, email: normalizeEmail(auction.raceEntry.athlete.email) },
      bidderEmail: normalizeEmail(won.bidder.email),
    };
  }
}
