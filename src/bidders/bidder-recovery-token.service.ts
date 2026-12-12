import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { bidderRecoveryTokenHash, type BidderRecoveryTokenHash } from '../common/bidder-recovery-token-hash';

const RECOVERY_TOKEN_BYTES = 32;

export type CreatedBidderRecoveryToken = {
  token: string;
  hash: BidderRecoveryTokenHash;
};

@Injectable()
export class BidderRecoveryTokenService {
  create(): CreatedBidderRecoveryToken {
    const token = randomBytes(RECOVERY_TOKEN_BYTES).toString('base64url');

    return { token, hash: this.hash(token) };
  }

  hash(token: string): BidderRecoveryTokenHash {
    return bidderRecoveryTokenHash(createHash('sha256').update(token).digest('hex'));
  }
}
