import { loadStripe } from '@stripe/stripe-js';
import { createPaymentConfirmLoader } from './stripe-confirm.ts';
import type { PaymentConfirmer } from './stripe-confirm.ts';

vi.mock('@stripe/stripe-js', () => ({ loadStripe: vi.fn() }));

describe('createPaymentConfirmLoader', () => {
  const stripe = { confirmCardPayment: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(loadStripe).mockResolvedValue(stripe as never);
  });

  describe('when there is no publishable key', () => {
    it.each([undefined, ''])('resolves null for %j without loading Stripe', async (key) => {
      await expect(createPaymentConfirmLoader(key)()).resolves.toBeNull();
      expect(loadStripe).not.toHaveBeenCalled();
    });
  });

  describe('when Stripe.js fails to load', () => {
    it('rejects', async () => {
      vi.mocked(loadStripe).mockResolvedValue(null);

      await expect(createPaymentConfirmLoader('pk_test_1')()).rejects.toThrow('stripe_load_failed');
    });
  });

  describe('when a previous load failed', () => {
    it('loads again', async () => {
      vi.mocked(loadStripe).mockResolvedValueOnce(null);
      const loader = createPaymentConfirmLoader('pk_test_1');

      await expect(loader()).rejects.toThrow('stripe_load_failed');
      await expect(loader()).resolves.not.toBeNull();

      expect(loadStripe).toHaveBeenCalledTimes(2);
    });
  });

  describe('when Stripe.js loads', () => {
    it('loads once for repeated calls', async () => {
      const loader = createPaymentConfirmLoader('pk_test_1');

      await loader();
      await loader();

      expect(loadStripe).toHaveBeenCalledTimes(1);
      expect(loadStripe).toHaveBeenCalledWith('pk_test_1');
    });
  });

  describe('confirm', () => {
    let confirmer: PaymentConfirmer;

    beforeEach(async () => {
      confirmer = (await createPaymentConfirmLoader('pk_test_1')()) as PaymentConfirmer;
    });

    it('forwards the secret and payment method', async () => {
      stripe.confirmCardPayment.mockResolvedValue({ paymentIntent: { status: 'succeeded' } });

      await confirmer.confirm('pi_secret', 'pm_1');

      expect(stripe.confirmCardPayment).toHaveBeenCalledWith('pi_secret', { payment_method: 'pm_1' });
    });

    describe('when the payment intent settles', () => {
      it.each([
        ['succeeded', 'succeeded'],
        ['requires_capture', 'succeeded'],
        ['processing', 'processing'],
      ])('maps %s to ok %s', async (intentStatus, status) => {
        stripe.confirmCardPayment.mockResolvedValue({ paymentIntent: { status: intentStatus } });

        await expect(confirmer.confirm('s', 'pm')).resolves.toEqual({ ok: true, status });
      });
    });

    describe('when Stripe returns an error', () => {
      it.each([
        [{ type: 'card_error', code: 'payment_intent_authentication_failure' }, 'authentication_failed'],
        [{ type: 'card_error', code: 'card_declined', message: 'Your card number 4242 was declined' }, 'declined'],
        [{ type: 'invalid_request_error', code: 'payment_intent_unexpected_state' }, 'closed'],
        [{ type: 'api_connection_error' }, 'unavailable'],
        [{ type: 'rate_limit_error', code: 'rate_limit' }, 'unavailable'],
      ])('maps %j to %s without leaking the message', async (error, kind) => {
        stripe.confirmCardPayment.mockResolvedValue({ error });

        await expect(confirmer.confirm('s', 'pm')).resolves.toEqual({ ok: false, kind });
      });
    });

    describe('when the intent has an unexpected status', () => {
      it('maps to unavailable', async () => {
        stripe.confirmCardPayment.mockResolvedValue({ paymentIntent: { status: 'requires_action' } });

        await expect(confirmer.confirm('s', 'pm')).resolves.toEqual({ ok: false, kind: 'unavailable' });
      });
    });

    describe('when Stripe rejects', () => {
      it('maps to unavailable', async () => {
        stripe.confirmCardPayment.mockRejectedValue(new Error('network'));

        await expect(confirmer.confirm('s', 'pm')).resolves.toEqual({ ok: false, kind: 'unavailable' });
      });
    });
  });
});
