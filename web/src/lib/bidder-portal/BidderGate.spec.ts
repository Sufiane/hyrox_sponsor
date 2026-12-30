import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import BidderGateHarness from './BidderGateHarness.test.svelte';
import type { PortalState } from './bidder-portal-state.ts';

describe('BidderGate', () => {
  let onretry: ReturnType<typeof vi.fn<() => void>>;

  function renderGate(state: PortalState<unknown>): void {
    onretry = vi.fn<() => void>();
    render(BidderGateHarness, {
      props: { state, recoveryApi: { requestRecovery: vi.fn() }, onretry },
    });
  }

  describe('when loading', () => {
    it('is busy and hides content', () => {
      renderGate({ kind: 'loading' });

      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(screen.queryByText('ready content')).not.toBeInTheDocument();
    });
  });

  describe('when signed out', () => {
    it('shows the recovery form', () => {
      renderGate({ kind: 'signed_out', expired: false });

      expect(screen.getByRole('heading', { name: 'Sign in to see your bids' })).toBeInTheDocument();
      expect(screen.getByLabelText('Email you bid with')).toBeInTheDocument();
    });

    it('shows the expired variant', () => {
      renderGate({ kind: 'signed_out', expired: true });

      expect(screen.getByRole('heading', { name: 'Your session expired' })).toBeInTheDocument();
    });
  });

  describe('when in error', () => {
    it('shows the message and retries', async () => {
      renderGate({ kind: 'error', message: 'Boom' });

      expect(screen.getByRole('alert')).toHaveTextContent('Boom');

      await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

      expect(onretry).toHaveBeenCalledTimes(1);
    });
  });

  describe('when not found', () => {
    it('renders the not found slot', () => {
      renderGate({ kind: 'not_found' });

      expect(screen.getByText('missing content')).toBeInTheDocument();
    });
  });

  describe('when ready', () => {
    it('renders the content', () => {
      renderGate({ kind: 'ready', value: 1 });

      expect(screen.getByText('ready content')).toBeInTheDocument();
    });
  });
});
