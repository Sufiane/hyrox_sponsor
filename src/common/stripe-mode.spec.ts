import { stripeKeyMode } from './stripe-mode';

describe('stripeKeyMode', () => {
  describe('when the key is a test key', () => {
    it.each(['sk_test_abc123', 'rk_test_abc123'])('returns test for %s', (key) => {
      expect(stripeKeyMode(key)).toBe('test');
    });
  });

  describe('when the key is a live key', () => {
    it.each(['sk_live_abc123', 'rk_live_abc123'])('returns live for %s', (key) => {
      expect(stripeKeyMode(key)).toBe('live');
    });
  });

  describe('when the prefix is unknown', () => {
    it.each(['sk_abc123', 'pk_test_abc123', 'whsec_abc', ''])('returns null for "%s"', (key) => {
      expect(stripeKeyMode(key)).toBeNull();
    });
  });
});
