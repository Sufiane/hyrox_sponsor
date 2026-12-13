export const STRIKE_REASON = {
  PROOF_MISSED_DEADLINE: 'proof_missed_deadline',
  DISPUTE_REFUNDED: 'dispute_refunded',
} as const;

export type StrikeReason = (typeof STRIKE_REASON)[keyof typeof STRIKE_REASON];

const STRIKE_REASONS: readonly string[] = Object.values(STRIKE_REASON);

export function isStrikeReason(value: string): value is StrikeReason {
  return STRIKE_REASONS.includes(value);
}
