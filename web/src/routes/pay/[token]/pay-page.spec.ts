import { render } from '@testing-library/svelte';
import { load, ssr } from './+page.ts';
import PayPage from './+page.svelte';

const openSession = vi.hoisted(() => vi.fn());

vi.mock('../../../lib/pay/payment-recovery-api.ts', () => ({
  createPaymentRecoveryApi: (): { openSession: typeof openSession } => ({ openSession }),
}));
vi.mock('../../../lib/pay/stripe-confirm.ts', () => ({
  createPaymentConfirmLoader: (): (() => Promise<null>) => async () => null,
}));

describe('pay page', () => {
  beforeEach(() => {
    openSession.mockReset().mockResolvedValue({ ok: false, status: 410, code: 'recovery_closed' });
  });

  describe('the route module', () => {
    it('renders in the browser only', () => {
      expect(ssr).toBe(false);
    });

    it('returns the token param', () => {
      expect((load as (event: unknown) => unknown)({ params: { token: 'abc' } })).toEqual({ token: 'abc' });
    });
  });

  describe('when rendered with a token', () => {
    beforeEach(() => {
      render(PayPage, { data: { token: 't' } });
    });

    it('opens exactly one session with that token', () => {
      expect(openSession).toHaveBeenCalledTimes(1);
      expect(openSession).toHaveBeenCalledWith('t');
    });

    it('sets the title and blocks indexing and referrers', () => {
      expect(document.title).toBe('Confirm your payment | Hyrox Sponsor');
      expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute(
        'content',
        'noindex, nofollow, noarchive',
      );
      expect(document.head.querySelector('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
    });
  });
});
