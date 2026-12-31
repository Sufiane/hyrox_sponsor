import { InvalidValueError } from './domain-error';
import type { Brand } from './brand';

export type PasswordResetTokenHash = Brand<string, 'PasswordResetTokenHash'>;

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function passwordResetTokenHash(raw: string): PasswordResetTokenHash {
  if (!SHA256_HEX.test(raw)) {
    throw new InvalidValueError('password_reset_token_hash_invalid');
  }

  return raw as PasswordResetTokenHash;
}
