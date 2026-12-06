import { cents } from '../common/money';
import { computeProcessingFee } from './processing-fee';

describe('when the gross amount is a normal bid', () => {
  it('takes 2.9% plus 30 cents', () => {
    expect(computeProcessingFee(cents(1_000))).toEqual({ amountCents: cents(59), refundCents: cents(941) });
  });
});

describe('when the gross amount is smaller than the fee', () => {
  it('caps the fee at the gross amount', () => {
    expect(computeProcessingFee(cents(20))).toEqual({ amountCents: cents(20), refundCents: cents(0) });
  });
});

describe('when the gross amount is exactly the fee', () => {
  it('refunds nothing', () => {
    expect(computeProcessingFee(cents(30))).toEqual({ amountCents: cents(30), refundCents: cents(0) });
  });
});

describe('when the gross amount is zero', () => {
  it('keeps a zero fee and refunds zero', () => {
    expect(computeProcessingFee(cents(0))).toEqual({ amountCents: cents(0), refundCents: cents(0) });
  });
});

describe('when the gross amount is large', () => {
  it('rounds the percent part to the nearest cent', () => {
    expect(computeProcessingFee(cents(100_000))).toEqual({ amountCents: cents(2_930), refundCents: cents(97_070) });
  });
});
