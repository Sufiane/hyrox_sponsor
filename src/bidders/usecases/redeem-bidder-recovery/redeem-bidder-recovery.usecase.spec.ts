import { Logger } from '@nestjs/common';
import { mockDeep, type DeepMockProxy } from 'vitest-mock-extended';
import type { BidderRecoveryTokenHash } from '../../../common/bidder-recovery-token-hash';
import type { BidderToken } from '../../../common/bidder-token';
import { UnauthorizedError } from '../../../common/domain-error';
import type { BidderId } from '../../../common/ids';
import type { BidderRecoveryTokenService } from '../../bidder-recovery-token.service';
import type { BidderTokenService } from '../../bidder-token.service';
import { RedeemBidderRecoveryUsecase } from './redeem-bidder-recovery.usecase';
import type { RedeemBidderRecoveryUsecaseDb } from './redeem-bidder-recovery.usecase.db';

describe('RedeemBidderRecoveryUsecase', () => {
  const hash = 'a'.repeat(64) as BidderRecoveryTokenHash;
  const id = 'bidder-1' as BidderId;
  const rawToken = 'raw-recovery-token';
  const expiresAt = new Date('2026-12-27T10:00:00Z');
  let db: DeepMockProxy<RedeemBidderRecoveryUsecaseDb>;
  let recoveryTokens: DeepMockProxy<BidderRecoveryTokenService>;
  let bidderTokens: DeepMockProxy<BidderTokenService>;
  let warn: ReturnType<typeof vi.spyOn>;
  let log: ReturnType<typeof vi.spyOn>;
  let usecase: RedeemBidderRecoveryUsecase;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    db = mockDeep<RedeemBidderRecoveryUsecaseDb>();
    recoveryTokens = mockDeep<BidderRecoveryTokenService>();
    bidderTokens = mockDeep<BidderTokenService>();
    recoveryTokens.hash.mockReturnValue(hash);
    bidderTokens.issue.mockResolvedValue({ token: 'new.signed.token' as BidderToken, expiresAt });
    usecase = new RedeemBidderRecoveryUsecase(db, recoveryTokens, bidderTokens);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('when the link is unknown, used or expired', () => {
    beforeEach(() => {
      db.consumeAndBumpVersion.mockResolvedValue(null);
    });

    it('rejects with bidder_recovery_link_invalid', async () => {
      const attempt = usecase.execute({ token: rawToken });

      await expect(attempt).rejects.toBeInstanceOf(UnauthorizedError);
      await expect(attempt).rejects.toMatchObject({ message: 'bidder_recovery_link_invalid' });
    });

    it('does not issue a token', async () => {
      await usecase.execute({ token: rawToken }).catch(() => undefined);

      expect(bidderTokens.issue).not.toHaveBeenCalled();
    });

    it('logs without the raw token or its hash', async () => {
      await usecase.execute({ token: rawToken }).catch(() => undefined);

      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).not.toContain(rawToken);
      expect(String(warn.mock.calls[0][0])).not.toContain(hash);
    });
  });

  describe('when the link is valid', () => {
    beforeEach(() => {
      db.consumeAndBumpVersion.mockResolvedValue({ bidderId: id, tokenVersion: 3 });
    });

    it('hashes the raw token before the lookup', async () => {
      await usecase.execute({ token: rawToken });

      expect(recoveryTokens.hash).toHaveBeenCalledWith(rawToken);
      expect(db.consumeAndBumpVersion).toHaveBeenCalledWith(hash);
    });

    it('issues the token at the bumped version', async () => {
      await usecase.execute({ token: rawToken });

      expect(bidderTokens.issue).toHaveBeenCalledWith(id, 3);
    });

    it('returns the token and its expiry', async () => {
      const result = await usecase.execute({ token: rawToken });

      expect(result).toEqual({ bidderToken: 'new.signed.token', bidderTokenExpiresAt: expiresAt });
    });

    it('logs the bidder id and version without the raw token', async () => {
      await usecase.execute({ token: rawToken });

      expect(log).toHaveBeenCalledWith('Redeemed bidder recovery for bidder-1 at version 3');
    });
  });
});
