import { stripeKeyMode } from '../../common/stripe-mode';

export type SmokeEnv = { STRIPE_MODE?: string; STRIPE_SECRET_KEY?: string };

export function assertSmokeSafe(env: SmokeEnv): string {
  if (env.STRIPE_MODE !== 'test') {
    throw new Error('smoke_mode_not_test');
  }

  const key = env.STRIPE_SECRET_KEY;

  if (key === undefined || key === '') {
    throw new Error('smoke_key_missing');
  }

  if (stripeKeyMode(key) !== 'test') {
    throw new Error('smoke_key_not_test');
  }

  return key;
}
