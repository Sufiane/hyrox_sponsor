import type { Prisma } from '@prisma/client';

export function heldBeforeOpen(now: Date): Prisma.AuctionWhereInput {
  return { status: 'SCHEDULED', openAt: { lte: now }, closeAt: { gt: now } };
}

export function approvedAwaitingPayout(): Prisma.AuctionWhereInput {
  return { status: 'CLOSED', outcome: 'PROOF_APPROVED', sponsorshipProof: { reviewedAt: { not: null } } };
}
