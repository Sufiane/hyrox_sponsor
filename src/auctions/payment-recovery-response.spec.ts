import type { Cents } from '../common/money';
import { stripePaymentMethodId } from '../common/stripe-ids';
import { toPaymentRecoveryResponse } from './payment-recovery-response';

describe('toPaymentRecoveryResponse', () => {
  it('returns the exact public shape with an ISO deadline', () => {
    expect(
      toPaymentRecoveryResponse({
        amountCents: 5_000 as Cents,
        zone: 'LEFT_PEC',
        raceName: 'Hyrox Zagreb',
        deadlineAt: new Date('2026-12-13T12:00:00.000Z'),
        clientSecret: 'pi_1_secret_abc',
        paymentMethodId: stripePaymentMethodId('pm_1'),
      }),
    ).toEqual({
      amountCents: 5_000,
      zone: 'LEFT_PEC',
      raceName: 'Hyrox Zagreb',
      deadlineAt: '2026-12-13T12:00:00.000Z',
      clientSecret: 'pi_1_secret_abc',
      paymentMethodId: 'pm_1',
    });
  });
});
