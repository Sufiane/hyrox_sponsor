import { InvalidValueError } from './domain-error';
import type { Brand } from './brand';

export type EmailVerificationTokenHash = Brand<string, 'EmailVerificationTokenHash'>;

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function emailVerificationTokenHash(raw: string): EmailVerificationTokenHash {
  if (!SHA256_HEX.test(raw)) {
    throw new InvalidValueError('email_verification_token_hash_invalid');
  }

  return raw as EmailVerificationTokenHash;
}
