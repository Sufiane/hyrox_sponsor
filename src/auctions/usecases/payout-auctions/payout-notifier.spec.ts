import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { normalizeEmail } from '../../../common/email';
import { athleteId as toAthleteId, auctionId as toAuctionId, bidId as toBidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { stripeConnectAccountId, stripePaymentIntentId } from '../../../common/stripe-ids';
import { Notifier } from '../../../notifications/notifier';
import type { PayoutTarget } from './payout-auctions.usecase.db';
import { PayoutNotifier } from './payout-notifier';

const auctionId = toAuctionId('auction-1');

function target(overrides: Partial<PayoutTarget> = {}): PayoutTarget {
  return {
    auctionId,
    attempt: 1,
    zone: 'LEFT_PEC',
    raceName: 'Hyrox London',
    athlete: {
      athleteId: toAthleteId('athlete-1'),
      name: 'Alex Runner',
      email: normalizeEmail('alex@example.com'),
      emailVerifiedAt: new Date('2026-11-01T00:00:00Z'),
      isBanned: false,
      connectAccountId: stripeConnectAccountId('acct_1'),
      detailsSubmitted: true,
      payoutsEnabled: true,
    },
    wonBid: { bidId: toBidId('bid-1'), amountCents: cents(10_000) },
    captured: { paymentIntentId: stripePaymentIntentId('pi_1'), amountCents: cents(10_000) },
    ...overrides,
  };
}

describe('PayoutNotifier', () => {
  let notifier: DeepMockProxy<Notifier>;
  let warn: MockInstance;
  let payoutNotifier: PayoutNotifier;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    notifier = mockDeep<Notifier>();
    notifier.send.mockResolvedValue(undefined);
    payoutNotifier = new PayoutNotifier(notifier);
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the target is complete', () => {
    it('sends the payout message to the athlete', async () => {
      await payoutNotifier.notify(target(), cents(1_500), cents(8_500));

      expect(notifier.send).toHaveBeenCalledTimes(1);
      expect(notifier.send).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'payout_sent_athlete',
          to: 'alex@example.com',
          idempotencyKey: 'auction-1:payout_sent_athlete',
        }),
      );
    });

    it('shows gross, commission and net in the text', async () => {
      await payoutNotifier.notify(target(), cents(1_500), cents(8_500));

      const [message] = notifier.send.mock.calls[0];

      expect(message.text).toContain('$100.00');
      expect(message.text).toContain('$15.00');
      expect(message.text).toContain('$85.00');
    });
  });

  describe('when there is no winning bid', () => {
    it('sends nothing and warns', async () => {
      await payoutNotifier.notify(target({ wonBid: null }), cents(1_500), cents(8_500));

      expect(notifier.send).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalled();
    });
  });

  describe('when sending fails', () => {
    beforeEach(() => {
      notifier.send.mockRejectedValue(new Error('provider said alex@example.com is bad'));
    });

    it('resolves and logs the error class only', async () => {
      await expect(payoutNotifier.notify(target(), cents(1_500), cents(8_500))).resolves.toBeUndefined();

      const logged = warn.mock.calls.flat().join(' ');

      expect(logged).toContain('Error');
      expect(logged).not.toContain('alex@example.com');
    });
  });
});
