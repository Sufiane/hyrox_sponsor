import { Logger } from '@nestjs/common';
import { type MockInstance } from 'vitest';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import { BidderTokenService } from '../bidders/bidder-token.service';
import { UnauthorizedError } from '../common/domain-error';
import { bidderId } from '../common/ids';
import { BidderAuthenticator } from './bidder-authenticator';
import { BidderPortalDb } from './bidder-portal.db';

const me = bidderId('bidder-1');

describe('BidderAuthenticator', () => {
  let db: DeepMockProxy<BidderPortalDb>;
  let tokens: DeepMockProxy<BidderTokenService>;
  let authenticator: BidderAuthenticator;
  let warn: MockInstance;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    db = mockDeep<BidderPortalDb>();
    tokens = mockDeep<BidderTokenService>();
    authenticator = new BidderAuthenticator(db, tokens);
    tokens.verify.mockResolvedValue({ bidderId: me, tokenVersion: 2 });
    tokens.assertCurrent.mockReturnValue(undefined);
    db.findBidderAuth.mockResolvedValue({ id: me, tokenVersion: 2 });
  });

  afterEach(() => {
    warn.mockRestore();
  });

  describe('when the token is valid and current', () => {
    it('returns the bidder id', async () => {
      await expect(authenticator.authenticate('raw')).resolves.toBe(me);
      expect(tokens.verify).toHaveBeenCalledWith('raw');
      expect(tokens.assertCurrent).toHaveBeenCalledWith({ bidderId: me, tokenVersion: 2 }, { id: me, tokenVersion: 2 });
    });
  });

  describe('when the token is missing, blank or badly signed', () => {
    it('propagates the verifier rejection without touching the db', async () => {
      tokens.verify.mockRejectedValue(new UnauthorizedError('bidder_token_required'));

      await expect(authenticator.authenticate(undefined)).rejects.toMatchObject({ code: 'bidder_token_required' });
      expect(db.findBidderAuth).not.toHaveBeenCalled();
    });
  });

  describe('when the bidder is unknown', () => {
    beforeEach(() => {
      db.findBidderAuth.mockResolvedValue(null);
    });

    it('rejects with bidder_token_required and logs the id', async () => {
      await expect(authenticator.authenticate('raw')).rejects.toBeInstanceOf(UnauthorizedError);
      await expect(authenticator.authenticate('raw')).rejects.toMatchObject({ code: 'bidder_token_required' });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('bidder-1'));
    });
  });

  describe('when the token version is stale', () => {
    beforeEach(() => {
      tokens.assertCurrent.mockImplementation(() => {
        throw new UnauthorizedError('bidder_token_required');
      });
    });

    it('rejects with bidder_token_required', async () => {
      await expect(authenticator.authenticate('raw')).rejects.toMatchObject({ code: 'bidder_token_required' });
    });
  });
});
