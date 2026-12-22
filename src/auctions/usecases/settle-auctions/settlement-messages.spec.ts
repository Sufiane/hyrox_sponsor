import { normalizeEmail } from '../../../common/email';
import { athleteId, auctionId, bidId } from '../../../common/ids';
import { cents } from '../../../common/money';
import { settlementMessages } from './settlement-messages';
import type { NotificationContext } from './notification-context';

const context: NotificationContext = {
  auctionId: auctionId('auction-1'),
  bidId: bidId('bid-1'),
  zone: 'LEFT_PEC',
  raceName: 'Hyrox London',
  raceTimezone: 'Europe/London',
  raceDate: new Date('2026-11-14T10:00:00Z'),
  proofDeadlineAt: new Date('2026-11-16T10:00:00Z'),
  amountCents: cents(5_000),
  athlete: { name: 'Alex Runner', email: normalizeEmail('alex@example.com') },
  athleteId: athleteId('athlete-1'),
  payoutStatus: 'READY',
  bidderEmail: normalizeEmail('sponsor@example.com'),
  actionDeadlineAt: new Date('2026-11-15T10:00:00Z'),
  recoveryLink: 'https://app.example.com/pay/secret-token',
  isFallback: false,
};

const webBaseUrl = 'https://web.example.com';
const fallbackContext: NotificationContext = { ...context, isFallback: true };

describe('settlementMessages', () => {
  describe('when the outcome is paid', () => {
    const [bidder, athlete] = settlementMessages('paid', context, webBaseUrl);

    it('addresses the bidder first and the athlete second', () => {
      expect(bidder.to).toBe('sponsor@example.com');
      expect(athlete.to).toBe('alex@example.com');
    });

    it('uses the paid kinds', () => {
      expect(bidder.kind).toBe('settlement_paid_bidder');
      expect(athlete.kind).toBe('settlement_paid_athlete');
    });

    it('tells the bidder the amount, zone, race and deadline', () => {
      expect(bidder.text).toContain('$50.00');
      expect(bidder.text).toContain('left pec');
      expect(bidder.text).toContain('Hyrox London');
      expect(bidder.text).toContain('Alex Runner');
      expect(bidder.text).toContain('November 16, 2026');
    });

    it('tells the athlete the next step without amount or bidder email', () => {
      expect(athlete.text).toContain('November 16, 2026');
      expect(athlete.text).not.toContain('$');
      expect(athlete.text).not.toContain('sponsor@example.com');
    });

    it('keys each message by auction, bid and kind', () => {
      expect(bidder.idempotencyKey).toBe('auction-1:bid-1:settlement_paid_bidder');
      expect(athlete.idempotencyKey).toBe('auction-1:bid-1:settlement_paid_athlete');
    });
  });

  describe('when the outcome is paid and no proof deadline is stored', () => {
    it('falls back to generic wording', () => {
      const [bidder] = settlementMessages('paid', { ...context, proofDeadlineAt: null }, webBaseUrl);

      expect(bidder.text).toContain('the proof deadline');
    });
  });

  describe('when the outcome is payment failed', () => {
    const [bidder, athlete] = settlementMessages('payment_failed', context, webBaseUrl);

    it('uses the failed kinds', () => {
      expect(bidder.kind).toBe('settlement_failed_bidder');
      expect(athlete.kind).toBe('settlement_failed_athlete');
    });

    it('tells the bidder that nothing was taken and no action is needed', () => {
      expect(bidder.text).toContain('No payment was taken');
      expect(bidder.text).toContain('No action is needed');
    });

    it('tells the athlete the spot is not sponsored without bidder details', () => {
      expect(athlete.text).toContain('not sponsored');
      expect(athlete.text).not.toContain('$');
      expect(athlete.text).not.toContain('sponsor@example.com');
    });
  });

  describe('when the outcome is handed over', () => {
    const messages = settlementMessages('handed_over', context, webBaseUrl);

    it('messages only the failed bidder', () => {
      expect(messages.map((message) => message.kind)).toEqual(['settlement_failed_bidder']);
      expect(messages[0].to).toBe('sponsor@example.com');
    });

    it('says the spot may be offered to another bidder without calling it dead', () => {
      expect(messages[0].text).toContain('The spot may be offered to another bidder.');
      expect(messages[0].text).not.toContain('No action is needed');
      expect(messages[0].text).not.toContain('not sponsored');
    });

    it('keys the message by auction, bid and kind', () => {
      expect(messages[0].idempotencyKey).toBe('auction-1:bid-1:settlement_failed_bidder');
    });

    it('leaks no other bidder identity or decline code', () => {
      expect(messages[0].text).not.toContain('alex@example.com');
      expect(messages[0].text).not.toMatch(/decline/i);
    });
  });

  describe('when the outcome is handed over after a fallback', () => {
    const messages = settlementMessages('handed_over', fallbackContext, webBaseUrl);

    it('messages only the failed runner-up', () => {
      expect(messages).toHaveLength(1);
      expect(messages[0].to).toBe('sponsor@example.com');
    });

    it('uses runner-up wording and says the spot may be offered to another bidder', () => {
      expect(messages[0].text).not.toContain('You won');
      expect(messages[0].text).toContain('The spot may be offered to another bidder.');
    });
  });

  describe('when the outcome is paid after a fallback', () => {
    const [bidder, athlete] = settlementMessages('paid', fallbackContext, webBaseUrl);

    it('uses the fallback receipt kind for the bidder and the paid kind for the athlete', () => {
      expect(bidder.kind).toBe('settlement_fallback_paid_bidder');
      expect(athlete.kind).toBe('settlement_paid_athlete');
      expect(bidder.to).toBe('sponsor@example.com');
      expect(athlete.to).toBe('alex@example.com');
    });

    it('explains the award, the charge to the saved card, the amount and the reference', () => {
      expect(bidder.text).toContain('original winning payment failed');
      expect(bidder.text).toContain('$50.00');
      expect(bidder.text).toContain('saved card');
      expect(bidder.text).toContain('Terms');
      expect(bidder.text).toContain('Reference: auction-1');
    });

    it('keeps the athlete message unchanged', () => {
      expect(athlete).toEqual(settlementMessages('paid', context, webBaseUrl)[1]);
    });

    it('keys the receipt by auction, bid and kind', () => {
      expect(bidder.idempotencyKey).toBe('auction-1:bid-1:settlement_fallback_paid_bidder');
    });
  });

  describe('when the outcome is payment failed after a fallback', () => {
    const [bidder, athlete] = settlementMessages('payment_failed', fallbackContext, webBaseUrl);

    it('uses the fallback failed kind for the bidder and the failed kind for the athlete', () => {
      expect(bidder.kind).toBe('settlement_fallback_failed_bidder');
      expect(athlete.kind).toBe('settlement_failed_athlete');
    });

    it('tells the bidder nothing was taken and no action is needed', () => {
      expect(bidder.text).toContain('$50.00');
      expect(bidder.text).toContain('original winner');
      expect(bidder.text).toContain('Nothing was taken');
      expect(bidder.text).toContain('No action is needed');
      expect(bidder.text).not.toMatch(/decline/i);
    });

    it('keeps the athlete message unchanged', () => {
      expect(athlete).toEqual(settlementMessages('payment_failed', context, webBaseUrl)[1]);
    });
  });

  describe('when the zone is ASS', () => {
    it('labels it glutes', () => {
      const [bidder] = settlementMessages('paid', { ...context, zone: 'ASS' }, webBaseUrl);

      expect(bidder.text).toContain('glutes');
    });
  });

  describe('when the zone has no label', () => {
    it('humanizes the enum name', () => {
      const [bidder] = settlementMessages('paid', { ...context, zone: 'SOME_NEW_ZONE' }, webBaseUrl);

      expect(bidder.text).toContain('some new zone');
    });
  });

  describe('when the outcome is action required', () => {
    const messages = settlementMessages('action_required', context, webBaseUrl);
    const [bidder] = messages;

    it('sends exactly one message, to the bidder', () => {
      expect(messages).toHaveLength(1);
      expect(bidder.to).toBe('sponsor@example.com');
      expect(bidder.kind).toBe('settlement_action_required_bidder');
    });

    it('uses the confirm payment subject', () => {
      expect(bidder.subject).toBe('Confirm your payment: left pec sponsorship at Hyrox London');
    });

    it('tells the bidder the amount, deadline in the race timezone and the link', () => {
      expect(bidder.text).toContain('$50.00');
      expect(bidder.text).toContain('November 15, 2026 at 10:00');
      expect(bidder.text).toContain('https://app.example.com/pay/secret-token');
    });

    it('uses a stable idempotency key', () => {
      expect(bidder.idempotencyKey).toBe('auction-1:bid-1:settlement_action_required_bidder');
    });

    it('mentions no decline code', () => {
      expect(bidder.text).not.toMatch(/decline/i);
    });
  });

  describe('when the outcome is action required without a link or deadline', () => {
    it('throws', () => {
      expect(() => settlementMessages('action_required', { ...context, recoveryLink: null }, webBaseUrl)).toThrow(
        'recovery_link_missing',
      );
      expect(() => settlementMessages('action_required', { ...context, actionDeadlineAt: null }, webBaseUrl)).toThrow(
        'action_deadline_missing',
      );
    });
  });

  describe('when the athlete payouts are ready', () => {
    const [bidder, athlete] = settlementMessages('paid', context, webBaseUrl);

    it('leaves the athlete message without a payouts paragraph', () => {
      expect(athlete.text).not.toContain('/account/payouts');
      expect(athlete.text).not.toContain('payouts are not set up');
    });

    it('leaves the bidder message without a payouts paragraph', () => {
      expect(bidder.text).not.toContain('/account/payouts');
    });
  });

  describe.each(['NOT_STARTED', 'INCOMPLETE', 'RESTRICTED'] as const)(
    'when the athlete payout status is %s',
    (status) => {
      const unready: NotificationContext = { ...context, payoutStatus: status };

      describe('and the outcome is paid', () => {
        const [bidder, athlete] = settlementMessages('paid', unready, webBaseUrl);

        it('adds the setup paragraph with the payouts link to the athlete message', () => {
          expect(athlete.text).toContain(
            'Your payouts are not set up yet, so you cannot be paid for this sponsorship until they are. Set up payouts here: https://web.example.com/account/payouts',
          );
        });

        it('keeps the athlete idempotency key', () => {
          expect(athlete.idempotencyKey).toBe('auction-1:bid-1:settlement_paid_athlete');
        });

        it('keeps the bidder message free of the paragraph', () => {
          expect(bidder.text).not.toContain('/account/payouts');
        });

        it('keeps the athlete message free of deadline, refund and amount wording', () => {
          expect(athlete.text).not.toMatch(/refund|forfeit/i);
          expect(athlete.text).not.toContain('$');
        });
      });

      describe('and the outcome is paid after a fallback', () => {
        const [, athlete] = settlementMessages('paid', { ...unready, isFallback: true }, webBaseUrl);

        it('adds the setup paragraph to the athlete message', () => {
          expect(athlete.text).toContain('https://web.example.com/account/payouts');
        });
      });

      describe('and the outcome is handed over', () => {
        const messages = settlementMessages('handed_over', unready, webBaseUrl);

        it('sends no athlete message and no paragraph', () => {
          expect(messages).toHaveLength(1);
          expect(messages[0].text).not.toContain('/account/payouts');
        });
      });
    },
  );
});
