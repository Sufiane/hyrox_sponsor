import { createHash, randomBytes } from 'node:crypto';
import { passwordResetTokenHash, type PasswordResetTokenHash } from './password-reset-token-hash';

const PASSWORD_RESET_TOKEN_BYTES = 32;

export type CreatedPasswordResetToken = { token: string; hash: PasswordResetTokenHash };

export function hashPasswordResetToken(token: string): PasswordResetTokenHash {
  return passwordResetTokenHash(createHash('sha256').update(token).digest('hex'));
}

export function createPasswordResetToken(): CreatedPasswordResetToken {
  const token = randomBytes(PASSWORD_RESET_TOKEN_BYTES).toString('base64url');

  return { token, hash: hashPasswordResetToken(token) };
}
