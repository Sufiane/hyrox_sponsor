import { BidderRecoveryTokenService } from './bidder-recovery-token.service';

describe('BidderRecoveryTokenService', () => {
  const service = new BidderRecoveryTokenService();

  describe('create', () => {
    it('returns a 43 character base64url token', () => {
      expect(service.create().token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    });

    it('returns the hash of the token', () => {
      const created = service.create();

      expect(created.hash).toBe(service.hash(created.token));
    });

    it('returns a different token each call', () => {
      expect(service.create().token).not.toBe(service.create().token);
    });
  });

  describe('hash', () => {
    it('is lowercase sha256 hex', () => {
      expect(service.hash('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    });
  });
});
