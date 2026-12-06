import type { DisputeId } from '../../../common/ids';

export type ResolveDisputeInput = {
  disputeId: DisputeId;
  decision: 'REFUND' | 'UPHOLD';
  resolutionNotes: string | null;
};
