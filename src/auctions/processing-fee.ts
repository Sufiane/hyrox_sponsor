import { cents, type Cents } from '../common/money';

const PROCESSING_FEE_BPS_NUMERATOR = 29;
const PROCESSING_FEE_BPS_DENOMINATOR = 1000;
const PROCESSING_FEE_FIXED_CENTS = 30;

export type ProcessingFee = { amountCents: Cents; refundCents: Cents };

export function computeProcessingFee(grossAmountCents: Cents): ProcessingFee {
  const percentCents = Math.round((grossAmountCents * PROCESSING_FEE_BPS_NUMERATOR) / PROCESSING_FEE_BPS_DENOMINATOR);
  const feeCents = cents(Math.min(grossAmountCents, percentCents + PROCESSING_FEE_FIXED_CENTS));
  const refundCents = cents(grossAmountCents - feeCents);

  return { amountCents: feeCents, refundCents };
}
