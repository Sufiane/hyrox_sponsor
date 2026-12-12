import { Injectable, Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UnauthorizedError } from '../common/domain-error';
import { auctionId, bidId, type AuctionId, type BidId } from '../common/ids';
import { paymentRecoveryToken, type PaymentRecoveryToken } from '../common/payment-recovery-token';

const RECOVERY_AUDIENCE = 'hyrox-payment-recovery';
const TOKEN_ISSUER = 'hyrox-api';
const MILLIS_PER_SECOND = 1000;

export type RecoveryClaims = { auctionId: AuctionId; bidId: BidId };

type RecoveryPayload = { sub?: unknown; bid?: unknown };

@Injectable()
export class PaymentRecoveryTokenService {
  private readonly logger = new Logger(PaymentRecoveryTokenService.name);

  constructor(private readonly jwt: JwtService) {}

  async issue(claims: RecoveryClaims, expiresAt: Date): Promise<PaymentRecoveryToken> {
    const signed = await this.jwt.signAsync(
      { sub: claims.auctionId, bid: claims.bidId, exp: Math.floor(expiresAt.getTime() / MILLIS_PER_SECOND) },
      { algorithm: 'HS256', audience: RECOVERY_AUDIENCE, issuer: TOKEN_ISSUER },
    );

    return paymentRecoveryToken(signed);
  }

  async verify(raw: string): Promise<RecoveryClaims> {
    const payload = await this.decode(raw.trim());

    if (typeof payload.sub !== 'string' || typeof payload.bid !== 'string') {
      throw this.reject('missing auction or bid claim');
    }

    try {
      return { auctionId: auctionId(payload.sub), bidId: bidId(payload.bid) };
    } catch (error) {
      throw this.reject(error instanceof Error ? error.message : String(error));
    }
  }

  private async decode(token: string): Promise<RecoveryPayload> {
    try {
      return await this.jwt.verifyAsync<RecoveryPayload>(token, {
        algorithms: ['HS256'],
        audience: RECOVERY_AUDIENCE,
        issuer: TOKEN_ISSUER,
      });
    } catch (error) {
      throw this.reject(error instanceof Error ? error.message : String(error));
    }
  }

  private reject(reason: string): UnauthorizedError {
    this.logger.warn(`Payment recovery token rejected: ${reason}`);

    return new UnauthorizedError('recovery_token_invalid');
  }
}
