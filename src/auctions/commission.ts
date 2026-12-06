import { cents, roundPercentOfCents, type Cents } from '../common/money';

export const COMMISSION_PERCENT = 15;
export const MINIMUM_COMMISSION_CENTS = 500;

export type CommissionBreakdown = {
  commissionCents: Cents;
  payoutCents: Cents;
};

export function computeCommission(grossAmountCents: Cents): CommissionBreakdown {
  const rawCommission = roundPercentOfCents(grossAmountCents, COMMISSION_PERCENT);
  const floored = Math.max(MINIMUM_COMMISSION_CENTS, rawCommission);
  const commissionCents = cents(Math.min(grossAmountCents, floored));
  const payoutCents = cents(grossAmountCents - commissionCents);

  return { commissionCents, payoutCents };
}
