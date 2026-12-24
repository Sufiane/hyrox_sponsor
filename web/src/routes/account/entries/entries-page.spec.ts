import { render, screen } from '@testing-library/svelte';
import EntriesPage from './+page.svelte';

const { fetchConnectStatus, fetchPayoutHolds } = vi.hoisted(() => ({
  fetchConnectStatus: vi.fn(),
  fetchPayoutHolds: vi.fn(),
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('../../../lib/auth/session.svelte.ts', () => ({
  session: { status: 'authenticated', athlete: { id: 'a1', name: 'Sam Kim', emailVerified: true } },
}));

vi.mock('../../../lib/results/authed-results-api.ts', () => ({
  authedResultSubmitApi: (): object => ({ listOwnEntries: (): Promise<never> => new Promise(() => {}) }),
}));

vi.mock('../../../lib/connect/authed-connect-api.ts', () => ({
  authedConnectApi: (): object => ({ fetchConnectStatus, fetchPayoutHolds, requestOnboardingLink: vi.fn() }),
}));

describe('entries page payout gate', () => {
  describe('when payouts are not ready', () => {
    it('shows the banner', async () => {
      fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'INCOMPLETE', requirementsDue: null } });
      fetchPayoutHolds.mockResolvedValue({
        ok: true,
        value: { payoutStatus: 'INCOMPLETE', holds: [] },
      });

      render(EntriesPage);

      expect(await screen.findByText(/Finish payout setup/)).toBeInTheDocument();
    });
  });

  describe('when an auction is held', () => {
    beforeEach(() => {
      fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'INCOMPLETE', requirementsDue: null } });
      fetchPayoutHolds.mockResolvedValue({
        ok: true,
        value: {
          payoutStatus: 'INCOMPLETE',
          holds: [
            {
              kind: 'AWAITING_OPEN',
              raceEntryId: 'entry-1',
              raceName: 'HYROX Marseille',
              raceDate: '2026-11-01T08:00:00.000Z',
              auctionCount: 1,
              since: '2026-11-02T08:00:00.000Z',
              deadlineAt: null,
            },
          ],
        },
      });
    });

    it('shows the held auctions list', async () => {
      render(EntriesPage);

      expect(await screen.findByText(/1 auction waiting to open/)).toBeInTheDocument();
    });
  });
});
