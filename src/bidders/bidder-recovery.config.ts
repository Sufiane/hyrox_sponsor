import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';

@Injectable()
export class BidderRecoveryConfig {
  readonly ttlSeconds: number;
  readonly webBaseUrl: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.ttlSeconds = config.get('BIDDER_RECOVERY_TTL_SECONDS', { infer: true });
    this.webBaseUrl = config.get('WEB_BASE_URL', { infer: true });
  }
}
