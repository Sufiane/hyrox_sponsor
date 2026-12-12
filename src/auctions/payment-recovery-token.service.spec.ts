import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { type MockInstance } from 'vitest';
import { UnauthorizedError } from '../common/domain-error';
import type { AuctionId, BidId } from '../common/ids';
import { PaymentRecoveryTokenService } from './payment-recovery-token.service';

const SECRET = 's'.repeat(32);
const NOW = new Date('2026-12-12T12:00:00.000Z');
const EXPIRES_AT = new Date('2026-12-13T12:00:00.000Z');
const claims = { auctionId: 'auction-1' as AuctionId, bidId: 'bid-1' as BidId };

function signRaw(payload: object, options: object = {}, secret: string = SECRET): Promise<string> {
  return new JwtService({ secret }).signAsync(payload, {
    algorithm: 'HS256',
    audience: 'hyrox-payment-recovery',
    issuer: 'hyrox-api',
    ...options,
  });
}

describe('PaymentRecoveryTokenService', () => {
  let service: PaymentRecoveryTokenService;
  let warn: MockInstance;

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    service = new PaymentRecoveryTokenService(new JwtService({ secret: SECRET }));
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
    vi.useRealTimers();
  });

  describe('when a token is issued', () => {
    it('verifies back to the same claims', async () => {
      const token = await service.issue(claims, EXPIRES_AT);

      await expect(service.verify(token)).resolves.toEqual(claims);
    });

    it('expires at the given instant', async () => {
      const token = await service.issue(claims, EXPIRES_AT);
      const payload = new JwtService({ secret: SECRET }).decode<{ exp: number }>(token);

      expect(payload.exp).toBe(EXPIRES_AT.getTime() / 1000);
    });
  });

  describe('when the token has expired', () => {
    it('rejects it', async () => {
      const token = await service.issue(claims, EXPIRES_AT);

      vi.setSystemTime(new Date(EXPIRES_AT.getTime() + 1000));

      await expect(service.verify(token)).rejects.toThrow(UnauthorizedError);
      await expect(service.verify(token)).rejects.toThrow('recovery_token_invalid');
    });
  });

  describe('when the token is for the bidder audience', () => {
    it('rejects it', async () => {
      const token = await signRaw({ sub: 'auction-1', bid: 'bid-1' }, { audience: 'hyrox-bidder', expiresIn: 900 });

      await expect(service.verify(token)).rejects.toThrow('recovery_token_invalid');
    });
  });

  describe('when the token is tampered with', () => {
    it('rejects it', async () => {
      const token = await service.issue(claims, EXPIRES_AT);
      const [header, body, signature] = token.split('.');
      const forged = Buffer.from(JSON.stringify({ sub: 'auction-2', bid: 'bid-1', exp: 9_999_999_999 })).toString(
        'base64url',
      );

      expect(forged).not.toBe(body);
      await expect(service.verify(`${header}.${forged}.${signature}`)).rejects.toThrow('recovery_token_invalid');
    });
  });

  describe('when the token is signed with another secret', () => {
    it('rejects it', async () => {
      const token = await signRaw({ sub: 'auction-1', bid: 'bid-1' }, { expiresIn: 900 }, 'x'.repeat(32));

      await expect(service.verify(token)).rejects.toThrow('recovery_token_invalid');
    });
  });

  describe('when the bid claim is missing', () => {
    it('rejects it', async () => {
      const token = await signRaw({ sub: 'auction-1' }, { expiresIn: 900 });

      await expect(service.verify(token)).rejects.toThrow('recovery_token_invalid');
    });
  });

  describe('when the value is not a token', () => {
    it('rejects it', async () => {
      await expect(service.verify('not-a-token')).rejects.toThrow('recovery_token_invalid');
    });
  });

  describe('when a token is rejected', () => {
    it('never logs the token', async () => {
      const token = await signRaw({ sub: 'auction-1' }, { expiresIn: 900 });

      await service.verify(token).catch(() => undefined);

      expect(warn).toHaveBeenCalled();
      expect(JSON.stringify(warn.mock.calls)).not.toContain(token);
    });
  });
});
