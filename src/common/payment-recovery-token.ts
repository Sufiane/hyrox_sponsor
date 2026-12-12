import type { Brand } from './brand';
import { InvalidValueError } from './domain-error';

export type PaymentRecoveryToken = Brand<string, 'PaymentRecoveryToken'>;

const PAYMENT_RECOVERY_TOKEN_MAX_LENGTH = 1024;
const PAYMENT_RECOVERY_TOKEN_PATTERN = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

export function paymentRecoveryToken(value: string): PaymentRecoveryToken {
  const trimmed = value.trim();

  if (trimmed.length > PAYMENT_RECOVERY_TOKEN_MAX_LENGTH || !PAYMENT_RECOVERY_TOKEN_PATTERN.test(trimmed)) {
    throw new InvalidValueError('payment_recovery_token_invalid');
  }

  return trimmed as PaymentRecoveryToken;
}
