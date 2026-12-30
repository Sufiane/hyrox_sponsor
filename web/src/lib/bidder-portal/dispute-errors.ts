export type DisputeOutcomeKind = 'refetch' | 'inline' | 'signed_out' | 'retry';

export interface DisputeOutcome {
  kind: DisputeOutcomeKind;
  message: string;
}

const TOO_MANY = 'Too many attempts. Wait a minute and try again.';
const REASON_MESSAGE = 'Describe what went wrong, in up to 1,000 characters.';

const OUTCOMES: Record<string, DisputeOutcome> = {
  dispute_already_open: { kind: 'refetch', message: 'A dispute is already open for this auction.' },
  dispute_not_eligible: { kind: 'refetch', message: 'This auction can no longer be disputed.' },
  auction_not_found: { kind: 'refetch', message: 'We could not find that auction among your bids.' },
  reason_required: { kind: 'inline', message: REASON_MESSAGE },
  validation_failed: { kind: 'inline', message: REASON_MESSAGE },
  bidder_token_required: { kind: 'signed_out', message: 'Your session expired. Request a new sign-in link.' },
};

export function disputeOutcome(code: string, status?: number): DisputeOutcome {
  if (status === 429) {
    return { kind: 'retry', message: TOO_MANY };
  }

  return (
    OUTCOMES[code] ?? {
      kind: 'retry',
      message: 'We could not send your dispute. Check your connection and try again.',
    }
  );
}
