import type { Prisma } from '@prisma/client';
import { NOT_PAYOUT_READY_ATHLETE } from '../../../connect/not-payout-ready-athlete';

export const BLOCKED_ATHLETE = { isBanned: false, emailVerifiedAt: { not: null }, OR: [...NOT_PAYOUT_READY_ATHLETE] };

export const STAFF_VISIBLE_ATHLETE = { OR: [...NOT_PAYOUT_READY_ATHLETE] };

export function blockedApproved(approvedBefore?: Date): Prisma.AuctionWhereInput {
  return {
    status: 'CLOSED',
    outcome: 'PROOF_APPROVED',
    sponsorshipProof: { reviewedAt: approvedBefore === undefined ? { not: null } : { lte: approvedBefore } },
  };
}
