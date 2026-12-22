import { payoutHoldActionLabel, payoutHoldMessage } from './payout-hold-copy.ts';

describe('payoutHoldMessage', () => {
  describe('when the hold is AWAITING_OPEN', () => {
    it('says one auction is waiting to open', () => {
      expect(payoutHoldMessage('AWAITING_OPEN', 1)).toBe('1 auction waiting to open until payouts are ready.');
    });

    it('pluralises the auction count', () => {
      expect(payoutHoldMessage('AWAITING_OPEN', 3)).toBe('3 auctions waiting to open until payouts are ready.');
    });
  });

  describe('when the hold is AWAITING_PAYOUT', () => {
    it('says the payout is on hold', () => {
      expect(payoutHoldMessage('AWAITING_PAYOUT', 1)).toBe(
        '1 auction sold. Your payout is on hold until payouts are ready.',
      );
    });

    it('pluralises the auction count', () => {
      expect(payoutHoldMessage('AWAITING_PAYOUT', 2)).toMatch(/^2 auctions sold/);
    });
  });
});

describe('payoutHoldActionLabel', () => {
  it.each([
    ['NOT_STARTED', 'Set up payouts'],
    ['INCOMPLETE', 'Continue setup'],
    ['RESTRICTED', 'Fix payout details'],
  ] as const)('labels %s as %s', (status, label) => {
    expect(payoutHoldActionLabel(status)).toBe(label);
  });

  describe('when status is READY', () => {
    it('returns null', () => {
      expect(payoutHoldActionLabel('READY')).toBeNull();
    });
  });
});
