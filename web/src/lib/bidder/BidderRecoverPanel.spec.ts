import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import type { ApiResult } from '../results/api-result.ts';
import type { BidderApi, BidderTokenResponse } from './bidder-api.ts';
import BidderRecoverPanel from './BidderRecoverPanel.svelte';
import type { BidderTokenStore } from './bidder-token-store.ts';

const REDEEMED: BidderTokenResponse = {
  bidderToken: 'n.e.w',
  bidderTokenExpiresAt: '2026-11-29T00:00:00.000Z',
};

describe('BidderRecoverPanel', () => {
  let redeemRecovery: Mock<BidderApi['redeemRecovery']>;
  let tokenStore: BidderTokenStore;
  let replaceState: ReturnType<typeof vi.spyOn>;

  function renderPanel(token: string | null): ReturnType<typeof render> {
    const api: BidderApi = {
      createSetupIntent: vi.fn(),
      reissueToken: vi.fn(),
      requestRecovery: vi.fn(),
      redeemRecovery,
      exportData: vi.fn(),
    };

    return render(BidderRecoverPanel, { api, tokenStore, token });
  }

  beforeEach(() => {
    redeemRecovery = vi.fn<BidderApi['redeemRecovery']>().mockResolvedValue({ ok: true, value: REDEEMED });
    tokenStore = { get: vi.fn(() => null), set: vi.fn(), clear: vi.fn() };
    replaceState = vi.spyOn(window.history, 'replaceState');
  });

  afterEach(() => {
    replaceState.mockRestore();
  });

  describe('when a token is present', () => {
    it('shows the sign in button', () => {
      renderPanel('raw-token');

      expect(screen.getByRole('button', { name: 'Sign in on this device' })).toBeEnabled();
    });

    it('sends no request on mount', () => {
      renderPanel('raw-token');

      expect(redeemRecovery).not.toHaveBeenCalled();
    });

    it('keeps the token in the url on mount', () => {
      renderPanel('raw-token');

      expect(replaceState).not.toHaveBeenCalled();
    });

    describe('when the button is clicked and the redemption succeeds', () => {
      beforeEach(async () => {
        renderPanel('raw-token');
        await userEvent.click(screen.getByRole('button', { name: 'Sign in on this device' }));
      });

      it('redeems the token once', () => {
        expect(redeemRecovery).toHaveBeenCalledTimes(1);
        expect(redeemRecovery).toHaveBeenCalledWith('raw-token');
      });

      it('stores the bidder token', () => {
        expect(tokenStore.set).toHaveBeenCalledWith('n.e.w', '2026-11-29T00:00:00.000Z');
      });

      it('strips the token from the url', () => {
        expect(replaceState).toHaveBeenCalledWith(window.history.state, '', window.location.pathname);
      });

      it('confirms sign in', () => {
        expect(screen.getByRole('status')).toHaveTextContent('You are signed in on this device.');
        expect(screen.getByRole('link', { name: 'View my bids' })).toHaveAttribute('href', '/bidder/bids');
      });

      it('removes the sign in button', () => {
        expect(screen.queryByRole('button', { name: 'Sign in on this device' })).toBeNull();
      });
    });

    describe('when the button is double clicked while pending', () => {
      let resolveRedeem: (result: ApiResult<BidderTokenResponse>) => void;

      beforeEach(async () => {
        redeemRecovery.mockReturnValue(
          new Promise<ApiResult<BidderTokenResponse>>((resolve) => {
            resolveRedeem = resolve;
          }),
        );
        renderPanel('raw-token');
        const button = screen.getByRole('button', { name: 'Sign in on this device' });

        await userEvent.dblClick(button);
      });

      it('sends one request', async () => {
        resolveRedeem({ ok: true, value: REDEEMED });
        await waitFor(() => expect(tokenStore.set).toHaveBeenCalledTimes(1));

        expect(redeemRecovery).toHaveBeenCalledTimes(1);
      });
    });

    describe('when the link is invalid', () => {
      beforeEach(async () => {
        redeemRecovery.mockResolvedValue({ ok: false, status: 401, code: 'bidder_recovery_link_invalid' });
        renderPanel('raw-token');
        await userEvent.click(screen.getByRole('button', { name: 'Sign in on this device' }));
      });

      it('shows the expired message', () => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          'This link has expired or was already used. Request a new one.',
        );
      });

      it('links to request a new one', () => {
        expect(screen.getByRole('link', { name: 'Request a new link' })).toHaveAttribute('href', '/bidder/bids');
      });

      it('does not store a token', () => {
        expect(tokenStore.set).not.toHaveBeenCalled();
      });

      it('does not offer a retry', () => {
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      });
    });

    describe('when the token is malformed', () => {
      beforeEach(async () => {
        redeemRecovery.mockResolvedValue({ ok: false, status: 400, code: 'validation_failed' });
        renderPanel('raw-token');
        await userEvent.click(screen.getByRole('button', { name: 'Sign in on this device' }));
      });

      it('shows the expired message', () => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          'This link has expired or was already used. Request a new one.',
        );
      });

      it('does not offer a retry', () => {
        expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      });
    });

    describe('when the network fails', () => {
      beforeEach(async () => {
        redeemRecovery.mockResolvedValueOnce({ ok: false, status: 0, code: 'request_failed' });
        renderPanel('raw-token');
        await userEvent.click(screen.getByRole('button', { name: 'Sign in on this device' }));
      });

      it('keeps the token in the url', () => {
        expect(replaceState).not.toHaveBeenCalled();
      });

      it('shows the connection message', () => {
        expect(screen.getByRole('alert')).toHaveTextContent('We could not reach the server.');
      });

      it('lets the user retry', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

        expect(redeemRecovery).toHaveBeenCalledTimes(2);
        expect(tokenStore.set).toHaveBeenCalledWith('n.e.w', '2026-11-29T00:00:00.000Z');
      });
    });
  });

  describe('when the token is missing', () => {
    it.each([null, ''])('shows the invalid state for %j without a request', (token) => {
      renderPanel(token);

      expect(screen.getByRole('alert')).toHaveTextContent('This link has expired or was already used.');
      expect(screen.queryByRole('button', { name: 'Sign in on this device' })).toBeNull();
      expect(redeemRecovery).not.toHaveBeenCalled();
    });
  });
});
