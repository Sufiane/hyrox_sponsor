import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import type { EnvironmentVariables } from '../config/env.validation';
import { BidderStrikeConfig } from './bidder-strike.config';

const DEFAULTS: Record<string, number> = {
  BIDDER_STRIKE_TEMP_BAN_THRESHOLD: 3,
  BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD: 5,
  BIDDER_TEMP_BAN_DAYS: 14,
  BIDDER_STRIKE_EXPIRY_DAYS: 180,
};

function configWith(values: Record<string, number>): ConfigService<EnvironmentVariables, true> {
  return { get: (key: string): number => values[key] } as unknown as ConfigService<EnvironmentVariables, true>;
}

describe('BidderStrikeConfig', () => {
  describe('when the thresholds are consistent', () => {
    it('exposes the values', () => {
      const config = new BidderStrikeConfig(configWith(DEFAULTS));

      expect(config.tempBanThreshold).toBe(3);
      expect(config.permanentBanThreshold).toBe(5);
      expect(config.tempBanDays).toBe(14);
      expect(config.expiryDays).toBe(180);
    });
  });

  describe('when the permanent threshold is not above the temporary one', () => {
    it('fails at construction', () => {
      expect(
        () => new BidderStrikeConfig(configWith({ ...DEFAULTS, BIDDER_STRIKE_PERMANENT_BAN_THRESHOLD: 3 })),
      ).toThrow('bidder_strike_thresholds_invalid');
    });
  });
});
