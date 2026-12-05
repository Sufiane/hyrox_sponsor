import { randomUUID } from 'node:crypto';
import type { Brand } from './brand';
import { InvalidValueError } from './domain-error';
import type { AuctionId } from './ids';

export type SponsorshipProofKey = Brand<string, 'SponsorshipProofKey'>;
export type ProofMediaExtension = 'jpg' | 'png' | 'webp' | 'mp4' | 'mov';

export const SPONSORSHIP_PROOF_KEY_PATTERN = /^sponsorship-proofs\/([a-z0-9]+)\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|mov)$/;

export function sponsorshipProofKey(value: string): SponsorshipProofKey {
  if (!SPONSORSHIP_PROOF_KEY_PATTERN.test(value)) {
    throw new InvalidValueError('proof_key_invalid');
  }

  return value as SponsorshipProofKey;
}

export function buildSponsorshipProofKey(auctionId: AuctionId, extension: ProofMediaExtension): SponsorshipProofKey {
  return sponsorshipProofKey(`sponsorship-proofs/${auctionId}/${randomUUID()}.${extension}`);
}

export function auctionIdOfProofKey(key: SponsorshipProofKey): string {
  const match = SPONSORSHIP_PROOF_KEY_PATTERN.exec(key);

  if (match === null) {
    throw new InvalidValueError('proof_key_invalid');
  }

  return match[1];
}
