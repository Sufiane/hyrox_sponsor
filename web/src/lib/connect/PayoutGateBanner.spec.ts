import { render, screen } from '@testing-library/svelte';
import type { Mock } from 'vitest';
import PayoutGateBanner from './PayoutGateBanner.svelte';
import type { PayoutGateContext } from './payout-gate-copy.ts';
import type { ApiResult } from '../results/api-result.ts';
import type { ConnectApi, ConnectStatus, ConnectStatusResponse } from './connect-api.ts';

function statusResult(status: ConnectStatus): ApiResult<ConnectStatusResponse> {
  return { ok: true, value: { status, requirementsDue: null } };
}

describe('PayoutGateBanner', () => {
  let fetchConnectStatus: Mock<ConnectApi['fetchConnectStatus']>;

  async function renderBanner(context: PayoutGateContext = 'entries'): Promise<void> {
    render(PayoutGateBanner, {
      props: { api: { fetchConnectStatus, fetchPayoutHolds: vi.fn(), requestOnboardingLink: vi.fn() }, context },
    });

    await vi.waitFor(() => expect(fetchConnectStatus).toHaveBeenCalledTimes(1));
    await Promise.resolve();
  }

  beforeEach(() => {
    fetchConnectStatus = vi.fn<ConnectApi['fetchConnectStatus']>();
  });

  describe.each([
    ['NOT_STARTED', /Set up payouts to get paid/, 'Set up payouts'],
    ['INCOMPLETE', /Finish payout setup/, 'Continue setup'],
    ['RESTRICTED', /Payouts need attention/, 'Fix payout details'],
  ] as const)('when status is %s', (status, pattern, ctaLabel) => {
    beforeEach(() => {
      fetchConnectStatus.mockResolvedValue(statusResult(status));
    });

    it('shows the message', async () => {
      await renderBanner();

      expect(await screen.findByRole('status')).toHaveTextContent(pattern);
    });

    it('links to the payouts page with the status call to action', async () => {
      await renderBanner();

      expect(await screen.findByRole('link', { name: ctaLabel })).toHaveAttribute('href', '/account/payouts');
    });
  });

  describe('when status is READY', () => {
    it('renders nothing', async () => {
      fetchConnectStatus.mockResolvedValue(statusResult('READY'));

      await renderBanner();

      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('when the status request fails', () => {
    it('renders nothing for an error result', async () => {
      fetchConnectStatus.mockResolvedValue({ ok: false, status: 500, code: 'internal_error' });

      await renderBanner();

      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('renders nothing for a thrown error', async () => {
      fetchConnectStatus.mockRejectedValue(new Error('network'));

      await renderBanner();

      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('while the status request is pending', () => {
    it('renders nothing', async () => {
      fetchConnectStatus.mockReturnValue(new Promise(() => {}));

      await renderBanner();

      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('when context is proofs', () => {
    it('shows the proofs sentence', async () => {
      fetchConnectStatus.mockResolvedValue(statusResult('NOT_STARTED'));

      await renderBanner('proofs');

      expect(await screen.findByRole('status')).toHaveTextContent(
        'You cannot be paid for an approved proof until payouts are set up.',
      );
    });
  });

  describe('when context is entries', () => {
    it('omits the proofs sentence', async () => {
      fetchConnectStatus.mockResolvedValue(statusResult('NOT_STARTED'));

      await renderBanner('entries');

      expect(await screen.findByRole('status')).not.toHaveTextContent('approved proof');
    });
  });
});
