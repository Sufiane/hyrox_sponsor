import { cents } from '../common/money';
import { COMMISSION_PERCENT, computeCommission, MINIMUM_COMMISSION_CENTS } from './commission';

describe('computeCommission', () => {
  describe('when the gross amount is zero', () => {
    it('returns zero commission and zero payout', () => {
      expect(computeCommission(cents(0))).toEqual({ commissionCents: 0, payoutCents: 0 });
    });
  });

  describe('when the gross amount is below the minimum commission', () => {
    it('takes the whole amount as commission', () => {
      expect(computeCommission(cents(250))).toEqual({ commissionCents: 250, payoutCents: 0 });
    });

    it('takes the whole amount as commission for a single cent', () => {
      expect(computeCommission(cents(1))).toEqual({ commissionCents: 1, payoutCents: 0 });
    });
  });

  describe('when 15 percent is below the $5 floor', () => {
    it('applies the $5 floor to $10.00', () => {
      expect(computeCommission(cents(1_000))).toEqual({ commissionCents: 500, payoutCents: 500 });
    });

    it('applies the $5 floor at the $33.00 crossover boundary', () => {
      expect(computeCommission(cents(3_300))).toEqual({ commissionCents: 500, payoutCents: 2_800 });
    });
  });

  describe('when 15 percent is above the $5 floor', () => {
    it('charges 15 percent at $34.00', () => {
      expect(computeCommission(cents(3_400))).toEqual({ commissionCents: 510, payoutCents: 2_890 });
    });

    it('charges 15 percent at $100.00', () => {
      expect(computeCommission(cents(10_000))).toEqual({ commissionCents: 1_500, payoutCents: 8_500 });
    });
  });

  describe('when the gross amount has a fractional cent share', () => {
    it('rounds half up at $110.25', () => {
      expect(computeCommission(cents(11_025))).toEqual({ commissionCents: 1_654, payoutCents: 9_371 });
    });
  });

  describe('for every tested gross amount', () => {
    it.each([0, 1, 250, 500, 1_000, 3_300, 3_400, 10_000, 11_025, 99_999])(
      'splits gross %i into commission and payout without loss',
      (gross) => {
        const result = computeCommission(cents(gross));

        expect(result.commissionCents + result.payoutCents).toBe(gross);
        expect(result.payoutCents).toBeGreaterThanOrEqual(0);
        expect(result.commissionCents).toBeGreaterThanOrEqual(Math.min(MINIMUM_COMMISSION_CENTS, gross));
      },
    );
  });

  it('exposes the configured rate and floor', () => {
    expect(COMMISSION_PERCENT).toBe(15);
    expect(MINIMUM_COMMISSION_CENTS).toBe(500);
  });
});
