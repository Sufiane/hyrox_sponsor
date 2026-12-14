import { describe, expect, it } from 'vitest';
import { assertSmokeSafe } from './smoke-guard';

describe('assertSmokeSafe', () => {
  describe('when STRIPE_MODE is test and the key is a test key', () => {
    it('returns the key for sk_test_', () => {
      expect(assertSmokeSafe({ STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'sk_test_abc' })).toBe('sk_test_abc');
    });

    it('returns the key for rk_test_', () => {
      expect(assertSmokeSafe({ STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'rk_test_abc' })).toBe('rk_test_abc');
    });
  });

  describe('when the key is a live key', () => {
    it('refuses sk_live_ even with STRIPE_MODE=test', () => {
      expect(() => assertSmokeSafe({ STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'sk_live_abc' })).toThrow(
        'smoke_key_not_test',
      );
    });

    it('refuses rk_live_ with STRIPE_MODE=live', () => {
      expect(() => assertSmokeSafe({ STRIPE_MODE: 'live', STRIPE_SECRET_KEY: 'rk_live_abc' })).toThrow(
        'smoke_mode_not_test',
      );
    });
  });

  describe('when STRIPE_MODE is not test', () => {
    it('refuses a missing mode', () => {
      expect(() => assertSmokeSafe({ STRIPE_SECRET_KEY: 'sk_test_abc' })).toThrow('smoke_mode_not_test');
    });

    it('refuses live mode with a test key', () => {
      expect(() => assertSmokeSafe({ STRIPE_MODE: 'live', STRIPE_SECRET_KEY: 'sk_test_abc' })).toThrow(
        'smoke_mode_not_test',
      );
    });
  });

  describe('when the key is missing or unrecognised', () => {
    it('refuses a missing key', () => {
      expect(() => assertSmokeSafe({ STRIPE_MODE: 'test' })).toThrow('smoke_key_missing');
    });

    it('refuses an unknown prefix', () => {
      expect(() => assertSmokeSafe({ STRIPE_MODE: 'test', STRIPE_SECRET_KEY: 'whatever' })).toThrow(
        'smoke_key_not_test',
      );
    });
  });
});
