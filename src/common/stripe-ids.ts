import type { Brand } from './brand';
import { InvalidValueError } from './domain-error';

export type StripePaymentIntentId = Brand<string, 'StripePaymentIntentId'>;
export type StripeCustomerId = Brand<string, 'StripeCustomerId'>;
export type StripeConnectAccountId = Brand<string, 'StripeConnectAccountId'>;
export type StripeSetupIntentId = Brand<string, 'StripeSetupIntentId'>;
export type StripePaymentMethodId = Brand<string, 'StripePaymentMethodId'>;
export type StripeTransferId = Brand<string, 'StripeTransferId'>;
export type StripeDisputeId = Brand<string, 'StripeDisputeId'>;

const STRIPE_ID_MAX_LENGTH = 255;
const CLIENT_SECRET_MARKER = '_secret_';

function prefixedStripeId<T extends string>(value: string, prefix: string, code: string): T {
  const trimmed = value.trim();

  if (!trimmed.startsWith(prefix) || trimmed.length === prefix.length || trimmed.length > STRIPE_ID_MAX_LENGTH) {
    throw new InvalidValueError(code);
  }

  return trimmed as T;
}

export function stripeConnectAccountId(value: string): StripeConnectAccountId {
  return prefixedStripeId(value, 'acct_', 'stripe_connect_account_id_invalid');
}

export function stripePaymentIntentId(value: string): StripePaymentIntentId {
  return prefixedStripeId(value, 'pi_', 'stripe_payment_intent_id_invalid');
}

export function stripeCustomerId(value: string): StripeCustomerId {
  return prefixedStripeId(value, 'cus_', 'stripe_customer_id_invalid');
}

export function stripeSetupIntentId(value: string): StripeSetupIntentId {
  return prefixedStripeId(value, 'seti_', 'stripe_setup_intent_id_invalid');
}

export function stripePaymentMethodId(value: string): StripePaymentMethodId {
  return prefixedStripeId(value, 'pm_', 'stripe_payment_method_id_invalid');
}

export function stripeTransferId(value: string): StripeTransferId {
  return prefixedStripeId(value, 'tr_', 'stripe_transfer_id_invalid');
}

export function stripeDisputeId(value: string): StripeDisputeId {
  return prefixedStripeId(value, 'dp_', 'stripe_dispute_id_invalid');
}

export function setupIntentIdFromClientSecret(clientSecret: string): StripeSetupIntentId {
  const markerAt = clientSecret.indexOf(CLIENT_SECRET_MARKER);

  if (markerAt <= 0 || markerAt + CLIENT_SECRET_MARKER.length >= clientSecret.length) {
    throw new InvalidValueError('stripe_setup_intent_client_secret_invalid');
  }

  try {
    return stripeSetupIntentId(clientSecret.slice(0, markerAt));
  } catch {
    throw new InvalidValueError('stripe_setup_intent_client_secret_invalid');
  }
}
