import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation';

@Injectable()
export class BidderStrikeConfig {
  readonly tempBanThreshold: number;
  readonly permanentBanThreshold: number;
  readonly tempBanDays: number;
  readonly expiryDays: number;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.tempBanThreshold = config.get('BIDDER_STRIKE_TEMP_BAN_THRESHOLD', { infer: true });
    this.permanentBanThreshold = config.get('BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD', { infer: true });
    this.tempBanDays = config.get('BIDDER_TEMP_BAN_DAYS', { infer: true });
    this.expiryDays = config.get('BIDDER_STRIKE_EXPIRY_DAYS', { infer: true });

    if (this.permanentBanThreshold <= this.tempBanThreshold) {
      throw new Error('bidder_strike_thresholds_invalid');
    }
  }
}
