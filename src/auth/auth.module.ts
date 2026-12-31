import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AthletesModule } from '../athletes/athletes.module';
import type { EnvironmentVariables } from '../config/env.validation';
import { NotificationsModule } from '../notifications/notifications.module';
import { AuthConfig } from './auth.config';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailVerificationTokenDb } from './email-verification-token.db';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PasswordHasher } from './password-hasher';
import { PasswordResetService } from './password-reset.service';
import { PasswordResetTokenDb } from './password-reset-token.db';
import { RefreshTokenDb } from './refresh-token.db';
import { TokenService } from './token.service';

@Module({
  imports: [
    AthletesModule,
    NotificationsModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>): { secret: string } => ({
        secret: config.get('JWT_SECRET', { infer: true }),
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthConfig,
    AuthService,
    TokenService,
    PasswordHasher,
    RefreshTokenDb,
    EmailVerificationTokenDb,
    PasswordResetService,
    PasswordResetTokenDb,
    JwtAuthGuard,
  ],
  exports: [JwtAuthGuard, TokenService, PasswordHasher, RefreshTokenDb],
})
export class AuthModule {}
