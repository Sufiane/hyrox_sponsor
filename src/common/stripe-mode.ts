export type StripeMode = 'test' | 'live';

export function stripeKeyMode(key: string): StripeMode | null {
  if (key.startsWith('sk_test_') || key.startsWith('rk_test_')) {
    return 'test';
  }

  if (key.startsWith('sk_live_') || key.startsWith('rk_live_')) {
    return 'live';
  }

  return null;
}
