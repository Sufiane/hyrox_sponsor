import { render, screen } from '@testing-library/svelte';
import EntriesPage from './+page.svelte';

const { fetchConnectStatus } = vi.hoisted(() => ({ fetchConnectStatus: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('../../../lib/auth/session.svelte.ts', () => ({
  session: { status: 'authenticated', athlete: { id: 'a1', name: 'Sam Kim', emailVerified: true } },
}));

vi.mock('../../../lib/results/authed-results-api.ts', () => ({
  authedResultSubmitApi: (): object => ({ listOwnEntries: (): Promise<never> => new Promise(() => {}) }),
}));

vi.mock('../../../lib/connect/authed-connect-api.ts', () => ({
  authedConnectApi: (): object => ({ fetchConnectStatus, requestOnboardingLink: vi.fn() }),
}));

describe('entries page payout gate', () => {
  describe('when payouts are not ready', () => {
    it('shows the banner', async () => {
      fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'INCOMPLETE', requirementsDue: null } });

      render(EntriesPage);

      expect(await screen.findByText(/Finish payout setup/)).toBeInTheDocument();
    });
  });
});
