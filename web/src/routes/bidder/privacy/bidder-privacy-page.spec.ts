import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { BidderTokenStore } from '../../../lib/bidder/bidder-token-store.ts';
import PrivacyPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  exportData: vi.fn(),
  requestRecovery: vi.fn(),
  runExport: vi.fn(),
  tokenStore: { get: vi.fn(), set: vi.fn(), clear: vi.fn() },
}));

vi.mock('../../../lib/bidder/bidder-session.ts', () => ({
  createBrowserBidderSession: (): unknown => ({
    baseUrl: 'http://api',
    api: { requestRecovery: mocks.requestRecovery, exportData: mocks.exportData },
    tokenStore: mocks.tokenStore satisfies BidderTokenStore,
  }),
}));
vi.mock('../../../lib/privacy/run-export.ts', () => ({ runExport: mocks.runExport }));

describe('bidder privacy page', () => {
  beforeEach(() => {
    mocks.exportData.mockReset();
    mocks.runExport.mockReset();
    mocks.tokenStore.get.mockReset().mockReturnValue('a.b.c');
    mocks.tokenStore.clear.mockReset();
  });

  describe('when signed out', () => {
    it('shows the sign-in gate instead of the export', async () => {
      mocks.tokenStore.get.mockReturnValue(null);
      render(PrivacyPage);

      expect(await screen.findByRole('heading', { name: /Sign in/ })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Download my data' })).toBeNull();
    });
  });

  describe('when signed in and the button is clicked', () => {
    it('triggers the export with the stored token', async () => {
      mocks.runExport.mockImplementation((request: () => Promise<Response>) => {
        void request();

        return Promise.resolve({ ok: true, value: undefined });
      });
      render(PrivacyPage);

      await userEvent.click(await screen.findByRole('button', { name: 'Download my data' }));

      expect(mocks.exportData).toHaveBeenCalledWith('a.b.c');
      expect(mocks.runExport).toHaveBeenCalledWith(expect.any(Function), 'hyrox-sponsor-bidder-export.json');
      expect(await screen.findByText('Your export was downloaded.')).toBeInTheDocument();
    });
  });

  describe('when the API answers 401', () => {
    it('clears the token and shows the expired gate', async () => {
      mocks.runExport.mockResolvedValue({ ok: false, status: 401, code: 'bidder_token_required' });
      render(PrivacyPage);

      await userEvent.click(await screen.findByRole('button', { name: 'Download my data' }));

      expect(mocks.tokenStore.clear).toHaveBeenCalledTimes(1);
      expect(await screen.findByRole('heading', { name: 'Your session expired' })).toBeInTheDocument();
    });
  });

  describe('when the request fails otherwise', () => {
    it('shows an alert and keeps the token', async () => {
      mocks.runExport.mockResolvedValue({ ok: false, status: 429, code: 'too_many_requests' });
      render(PrivacyPage);

      await userEvent.click(await screen.findByRole('button', { name: 'Download my data' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Try again in a minute.');
      expect(mocks.tokenStore.clear).not.toHaveBeenCalled();
    });
  });
});
