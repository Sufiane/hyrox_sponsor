import type { AuctionOutcome, DisputeStatus, ProofReviewStatus } from '@prisma/client';

export type CanRaiseDisputeInput = {
  isWinner: boolean;
  outcome: AuctionOutcome;
  proofReviewStatus: ProofReviewStatus | null;
  latestDisputeStatus: DisputeStatus | null;
};

export function canRaiseDispute(input: CanRaiseDisputeInput): boolean {
  const hasActiveDispute = input.latestDisputeStatus === 'OPEN' || input.latestDisputeStatus === 'ARBITRATION';

  return (
    input.isWinner && input.outcome === 'PROOF_APPROVED' && input.proofReviewStatus === 'APPROVED' && !hasActiveDispute
  );
}
