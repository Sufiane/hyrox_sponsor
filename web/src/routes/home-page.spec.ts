import { render, screen } from '@testing-library/svelte';
import HomePage from './+page.svelte';

const { fetchConnectStatus } = vi.hoisted(() => ({ fetchConnectStatus: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('../lib/auth/session.svelte.ts', () => ({
  session: { status: 'authenticated', athlete: { id: 'a1', name: 'Sam Kim', emailVerified: true } },
}));

vi.mock('../lib/connect/authed-connect-api.ts', () => ({
  authedConnectApi: (): object => ({ fetchConnectStatus, requestOnboardingLink: vi.fn() }),
}));

describe('home page payout gate', () => {
  describe('when payouts are not ready', () => {
    it('shows the banner', async () => {
      fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'NOT_STARTED', requirementsDue: null } });

      render(HomePage);

      expect(await screen.findByText(/Your auctions will not open until payouts are set up/)).toBeInTheDocument();
    });
  });

  describe('when payouts are ready', () => {
    it('shows no banner', async () => {
      fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'READY', requirementsDue: null } });

      render(HomePage);

      await vi.waitFor(() => expect(fetchConnectStatus).toHaveBeenCalled());
      await Promise.resolve();

      expect(screen.queryByText(/Your auctions will not open/)).toBeNull();
    });
  });
});
