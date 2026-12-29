import { loadStripe } from '@stripe/stripe-js';
import type { PaymentIntentResult, Stripe } from '@stripe/stripe-js';

export type PaymentConfirmResult =
  | { ok: true; status: 'succeeded' | 'processing' }
  | { ok: false; kind: 'declined' | 'authentication_failed' | 'closed' | 'unavailable' };

export interface PaymentConfirmer {
  confirm(clientSecret: string, paymentMethodId: string): Promise<PaymentConfirmResult>;
}

export type PaymentConfirmLoader = () => Promise<PaymentConfirmer | null>;

const UNAVAILABLE: PaymentConfirmResult = { ok: false, kind: 'unavailable' };

function mapResult(result: PaymentIntentResult): PaymentConfirmResult {
  if (result.error != null) {
    if (result.error.code === 'payment_intent_authentication_failure') {
      return { ok: false, kind: 'authentication_failed' };
    }

    if (result.error.code === 'payment_intent_unexpected_state') {
      return { ok: false, kind: 'closed' };
    }

    return result.error.type === 'card_error' ? { ok: false, kind: 'declined' } : UNAVAILABLE;
  }

  switch (result.paymentIntent.status) {
    case 'succeeded':
    case 'requires_capture':
      return { ok: true, status: 'succeeded' };
    case 'processing':
      return { ok: true, status: 'processing' };
    default:
      return UNAVAILABLE;
  }
}

function wrap(stripe: Stripe): PaymentConfirmer {
  return {
    async confirm(clientSecret: string, paymentMethodId: string): Promise<PaymentConfirmResult> {
      try {
        return mapResult(await stripe.confirmCardPayment(clientSecret, { payment_method: paymentMethodId }));
      } catch {
        return UNAVAILABLE;
      }
    },
  };
}

async function loadConfirmer(publishableKey: string): Promise<PaymentConfirmer> {
  const stripe = await loadStripe(publishableKey);

  if (stripe == null) {
    throw new Error('stripe_load_failed');
  }

  return wrap(stripe);
}

export function createPaymentConfirmLoader(publishableKey: string | undefined): PaymentConfirmLoader {
  let pending: Promise<PaymentConfirmer> | null = null;

  return async (): Promise<PaymentConfirmer | null> => {
    if (publishableKey == null || publishableKey === '') {
      return null;
    }

    pending ??= loadConfirmer(publishableKey).catch((error: unknown): never => {
      pending = null;

      throw error;
    });

    return pending;
  };
}
