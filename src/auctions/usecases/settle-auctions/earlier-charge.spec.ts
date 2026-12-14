import { cents } from '../../../common/money';
import { stripePaymentIntentId } from '../../../common/stripe-ids';
import type { IntentSnapshot, IntentStatus } from '../../../stripe/stripe-gateway';
import { classifyEarlierCharge, isAdoptableIgnoringDispute, pickEarlierCharge } from './earlier-charge';

const bidAmount = cents(5_000);

function intent(id: string, status: IntentStatus, overrides: Partial<IntentSnapshot> = {}): IntentSnapshot {
  return {
    id: stripePaymentIntentId(id),
    status,
    amountCents: bidAmount,
    refundedCents: cents(0),
    disputed: false,
    dispute: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    origin: { kind: 'unknown' },
    ...overrides,
  };
}

describe('pickEarlierCharge', () => {
  describe('when there is none', () => {
    it('returns null', () => {
      expect(pickEarlierCharge([], bidAmount)).toBeNull();
    });
  });

  describe('when a succeeded charge sits among failed ones', () => {
    it('picks the succeeded one', () => {
      const picked = pickEarlierCharge([intent('pi_a', 'canceled'), intent('pi_b', 'succeeded')], bidAmount);

      expect(picked?.id).toBe('pi_b');
    });
  });

  describe.each([
    ['was refunded', { refundedCents: cents(5_000) }],
    ['has another amount', { amountCents: cents(4_000) }],
    ['was disputed', { disputed: true }],
  ])('when the first succeeded charge %s', (_label, overrides) => {
    it('picks the adoptable one', () => {
      const picked = pickEarlierCharge(
        [intent('pi_a', 'succeeded', overrides), intent('pi_b', 'succeeded')],
        bidAmount,
      );

      expect(picked?.id).toBe('pi_b');
    });
  });

  describe('when the only succeeded charge is not adoptable', () => {
    it('still picks it over a failed one', () => {
      const picked = pickEarlierCharge(
        [intent('pi_a', 'canceled'), intent('pi_b', 'succeeded', { disputed: true })],
        bidAmount,
      );

      expect(picked?.id).toBe('pi_b');
    });
  });

  describe('when one charge is processing and another declined', () => {
    it('picks the processing one', () => {
      const picked = pickEarlierCharge(
        [intent('pi_a', 'requires_payment_method'), intent('pi_b', 'processing')],
        bidAmount,
      );

      expect(picked?.id).toBe('pi_b');
    });
  });

  describe('when one charge has an unhandled status and another declined', () => {
    it('picks the unhandled one so nothing is declined blindly', () => {
      const picked = pickEarlierCharge([intent('pi_a', 'requires_payment_method'), intent('pi_b', 'other')], bidAmount);

      expect(picked?.id).toBe('pi_b');
    });
  });
});

describe('classifyEarlierCharge', () => {
  describe('when there is no earlier charge', () => {
    it('returns none', () => {
      expect(classifyEarlierCharge(null, bidAmount)).toBe('none');
    });
  });

  describe('when the charge is adoptable', () => {
    it('returns adopt', () => {
      expect(classifyEarlierCharge(intent('pi_a', 'succeeded'), bidAmount)).toBe('adopt');
    });
  });

  describe.each([
    ['requires_action', 'authenticate'],
    ['requires_payment_method', 'fail'],
    ['canceled', 'fail'],
    ['processing', 'processing'],
    ['requires_capture', 'needs_staff'],
    ['other', 'needs_staff'],
  ] as const)('when the status is %s', (status, expected) => {
    it(`returns ${expected}`, () => {
      expect(classifyEarlierCharge(intent('pi_a', status), bidAmount)).toBe(expected);
    });
  });

  describe.each([
    ['was refunded', { refundedCents: cents(5_000) }],
    ['has another amount', { amountCents: cents(4_000) }],
    ['was disputed', { disputed: true }],
  ])('when a succeeded charge %s', (_label, overrides) => {
    it('returns needs_staff', () => {
      expect(classifyEarlierCharge(intent('pi_a', 'succeeded', overrides), bidAmount)).toBe('needs_staff');
    });
  });
});

describe('isAdoptableIgnoringDispute', () => {
  describe('when a succeeded charge matches the amount with no refund', () => {
    it.each([false, true])('is true with disputed=%s', (disputed) => {
      expect(isAdoptableIgnoringDispute(intent('pi_a', 'succeeded', { disputed }), bidAmount)).toBe(true);
    });
  });

  describe.each([
    ['is not succeeded', intent('pi_a', 'processing')],
    ['was partly refunded', intent('pi_a', 'succeeded', { refundedCents: cents(1) })],
    ['has another amount', intent('pi_a', 'succeeded', { amountCents: cents(4_000) })],
  ])('when the charge %s', (_label, found) => {
    it('is false', () => {
      expect(isAdoptableIgnoringDispute(found, bidAmount)).toBe(false);
    });
  });
});
