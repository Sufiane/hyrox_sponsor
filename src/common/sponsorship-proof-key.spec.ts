import { InvalidValueError } from './domain-error';
import type { AuctionId } from './ids';
import { auctionIdOfProofKey, buildSponsorshipProofKey, sponsorshipProofKey } from './sponsorship-proof-key';

describe('sponsorshipProofKey', () => {
  describe('when the value has the expected shape', () => {
    it.each(['jpg', 'png', 'webp', 'mp4', 'mov'])('returns the %s key', (extension) => {
      const value = `sponsorship-proofs/ckabc123/123e4567-e89b-12d3-a456-426614174000.${extension}`;

      expect(sponsorshipProofKey(value)).toBe(value);
    });
  });

  describe('when the value is malformed', () => {
    it.each([
      '',
      'sponsorship-proofs/x/y.exe',
      'race-results/abc123/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.jpg',
      'sponsorship-proofs/abc123/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.pdf',
      'sponsorship-proofs/abc123/not-a-uuid.mp4',
      'sponsorship-proofs/abc/../0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.mp4',
      'sponsorship-proofs/abc123/0b8f6f3e-6a8c-4a6e-9a43-2f3b1d0b9c11.mp4\n',
    ])('throws InvalidValueError for %j', (value) => {
      expect(() => sponsorshipProofKey(value)).toThrow(InvalidValueError);
      expect(() => sponsorshipProofKey(value)).toThrow('proof_key_invalid');
    });
  });
});

describe('buildSponsorshipProofKey', () => {
  it('embeds the auction id and extension in a valid key', () => {
    const key = buildSponsorshipProofKey('ckabc123' as AuctionId, 'mov');

    expect(auctionIdOfProofKey(key)).toBe('ckabc123');
    expect(key.endsWith('.mov')).toBe(true);
    expect(() => sponsorshipProofKey(key)).not.toThrow();
  });
});
