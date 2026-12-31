import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';

@Injectable()
export class AuthConfig {
  readonly jwtSecret: string;
  readonly accessTtlSeconds: number;
  readonly refreshTtlSeconds: number;
  readonly webBaseUrl: string;
  readonly emailVerificationTtlSeconds: number;
  readonly passwordResetTtlSeconds: number;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.jwtSecret = config.get('JWT_SECRET', { infer: true });
    this.accessTtlSeconds = config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
    this.refreshTtlSeconds = config.get('REFRESH_TOKEN_TTL_SECONDS', { infer: true });
    this.webBaseUrl = config.get('WEB_BASE_URL', { infer: true });
    this.emailVerificationTtlSeconds = config.get('EMAIL_VERIFICATION_TTL_SECONDS', { infer: true });
    this.passwordResetTtlSeconds = config.get('PASSWORD_RESET_TTL_SECONDS', { infer: true });
  }
}
