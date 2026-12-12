import { InvalidValueError } from './domain-error';
import type { Brand } from './brand';

export type BidderRecoveryTokenHash = Brand<string, 'BidderRecoveryTokenHash'>;

const SHA256_HEX = /^[0-9a-f]{64}$/;

export function bidderRecoveryTokenHash(raw: string): BidderRecoveryTokenHash {
  if (!SHA256_HEX.test(raw)) {
    throw new InvalidValueError('bidder_recovery_token_hash_invalid');
  }

  return raw as BidderRecoveryTokenHash;
}
