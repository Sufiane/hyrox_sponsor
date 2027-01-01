export const BIDDER_STRIKE_REASON = {
  PAYMENT_FAILED: 'payment_failed',
  SCA_ABANDONED: 'sca_abandoned',
  DISPUTE_LOST: 'dispute_lost',
} as const;

export type BidderStrikeReason = (typeof BIDDER_STRIKE_REASON)[keyof typeof BIDDER_STRIKE_REASON];

const BIDDER_STRIKE_REASONS: readonly string[] = Object.values(BIDDER_STRIKE_REASON);

export function isBidderStrikeReason(value: string): value is BidderStrikeReason {
  return BIDDER_STRIKE_REASONS.includes(value);
}
