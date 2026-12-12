import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import type { EnvironmentVariables } from '../config/env.validation';
import { PaymentRecoveryTokenService } from './payment-recovery-token.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>): { secret: string } => ({
        secret: config.get('BIDDER_JWT_SECRET', { infer: true }),
      }),
    }),
  ],
  providers: [PaymentRecoveryTokenService],
  exports: [PaymentRecoveryTokenService],
})
export class PaymentRecoveryTokenModule {}
