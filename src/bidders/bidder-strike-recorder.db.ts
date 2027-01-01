import type { Prisma } from '@prisma/client';
import type { BidderStrikeReason } from '../common/bidder-strike-reason';
import type { AuctionId, BidderId } from '../common/ids';
import { BAN_REASON_STRIKE_LIMIT, decideBan, strikeCutoff, type BanPolicy } from './bidder-strike.policy';

export type RecordBidderStrikeInput = { bidderId: BidderId; auctionId: AuctionId; reason: BidderStrikeReason };

export type RecordBidderStrikeResult = {
  recorded: boolean;
  activeCount: number;
  ban: 'none' | 'temporary' | 'permanent';
};

type LockedBidder = { banned_at: Date | null; ban_expires_at: Date | null };

export function activeStrikeWhere(
  bidderId: BidderId,
  now: Date,
  policy: Pick<BanPolicy, 'expiryDays'>,
): Prisma.BidderStrikeWhereInput {
  return { bidderId, reversedAt: null, createdAt: { gt: strikeCutoff(now, policy) } };
}

export async function recordBidderStrike(
  tx: Prisma.TransactionClient,
  input: RecordBidderStrikeInput,
  policy: BanPolicy,
): Promise<RecordBidderStrikeResult> {
  const locked = await tx.$queryRaw<LockedBidder[]>`
    SELECT "banned_at", "ban_expires_at" FROM "bidders" WHERE "id" = ${input.bidderId} FOR UPDATE
  `;

  if (locked.length === 0) {
    throw new Error('bidder_not_found');
  }

  const now = new Date();
  const inserted = await tx.bidderStrike.createMany({
    data: [{ bidderId: input.bidderId, reason: input.reason, triggeringAuctionId: input.auctionId }],
    skipDuplicates: true,
  });
  const activeCount = await tx.bidderStrike.count({ where: activeStrikeWhere(input.bidderId, now, policy) });

  if (inserted.count === 0) {
    return { recorded: false, activeCount, ban: 'none' };
  }

  const decision = decideBan(
    activeCount,
    { bannedAt: locked[0].banned_at, banExpiresAt: locked[0].ban_expires_at },
    now,
    policy,
  );

  if (decision.kind === 'none') {
    return { recorded: true, activeCount, ban: 'none' };
  }

  await tx.bidder.update({
    where: { id: input.bidderId },
    data: {
      bannedAt: now,
      banExpiresAt: decision.kind === 'temporary' ? decision.expiresAt : null,
      banReason: BAN_REASON_STRIKE_LIMIT,
    },
  });

  return { recorded: true, activeCount, ban: decision.kind };
}
