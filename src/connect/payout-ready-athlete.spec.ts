import { PAYOUT_READY_ATHLETE } from './payout-ready-athlete';

describe('PAYOUT_READY_ATHLETE', () => {
  it('requires an unbanned athlete with a submitted, payouts-enabled Connect account', () => {
    expect(PAYOUT_READY_ATHLETE).toEqual({
      isBanned: false,
      stripeConnectAccountId: { not: null },
      stripeConnectDetailsSubmitted: true,
      stripeConnectPayoutsEnabled: true,
    });
  });
});
