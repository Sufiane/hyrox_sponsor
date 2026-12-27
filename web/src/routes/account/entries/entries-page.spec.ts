import { render, screen, within } from '@testing-library/svelte';
import EntriesPage from './+page.svelte';

const { fetchConnectStatus, fetchPayoutHolds, listOwnEntries } = vi.hoisted(() => ({
  fetchConnectStatus: vi.fn(),
  fetchPayoutHolds: vi.fn(),
  listOwnEntries: vi.fn(),
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('../../../lib/auth/session.svelte.ts', () => ({
  session: { status: 'authenticated', athlete: { id: 'a1', name: 'Sam Kim', emailVerified: true } },
}));

vi.mock('../../../lib/results/authed-results-api.ts', () => ({
  authedResultSubmitApi: (): object => ({ listOwnEntries }),
}));

vi.mock('../../../lib/connect/authed-connect-api.ts', () => ({
  authedConnectApi: (): object => ({ fetchConnectStatus, fetchPayoutHolds, requestOnboardingLink: vi.fn() }),
}));

const HOLD = {
  kind: 'AWAITING_OPEN',
  raceEntryId: 'entry-1',
  raceName: 'HYROX Marseille',
  raceDate: '2026-11-01T08:00:00.000Z',
  auctionCount: 1,
  since: '2026-11-02T08:00:00.000Z',
  deadlineAt: null,
};

beforeEach(() => {
  listOwnEntries.mockReset();
  listOwnEntries.mockReturnValue(new Promise(() => {}));
});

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

describe('entries page payout state', () => {
  beforeEach(() => {
    fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'INCOMPLETE', requirementsDue: null } });
    fetchPayoutHolds.mockResolvedValue({ ok: true, value: { payoutStatus: 'INCOMPLETE', holds: [HOLD] } });
    listOwnEntries.mockResolvedValue({
      ok: true,
      value: {
        items: [
          {
            raceEntryId: 'entry-1',
            raceName: 'HYROX Marseille',
            raceDate: '2026-11-01T08:00:00.000Z',
            timezone: 'Europe/Paris',
            division: 'SINGLE_OPEN_MEN',
            bibVerificationStatus: 'PENDING',
            resultStatus: null,
          },
        ],
      },
    });
  });

  describe('when an entry has a held auction', () => {
    it('shows a single payout call to action on the page', async () => {
      render(EntriesPage);

      await screen.findByRole('list', { name: 'Your race entries' });

      expect(screen.getAllByRole('link', { name: 'Continue setup' })).toHaveLength(1);
    });

    it('marks the entry card with its payout state', async () => {
      render(EntriesPage);

      const cards = await screen.findByRole('list', { name: 'Your race entries' });

      expect(await within(cards).findByText('Auction waiting to open')).toBeInTheDocument();
    });
  });

  describe('when the holds fail to load', () => {
    beforeEach(() => {
      fetchPayoutHolds.mockResolvedValue({ ok: false, status: 500, code: 'boom' });
    });

    it('hides the Payout column and payout pills', async () => {
      render(EntriesPage);

      const cards = await screen.findByRole('list', { name: 'Your race entries' });
      await vi.waitFor(() => expect(fetchPayoutHolds).toHaveBeenCalled());

      expect(screen.queryByRole('columnheader', { name: 'Payout' })).toBeNull();
      expect(within(cards).queryByText(/Payout on hold|Auction waiting/)).toBeNull();
    });
  });
});

describe('entries page add race call to action', () => {
  beforeEach(() => {
    fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'ACTIVE', requirementsDue: null } });
    fetchPayoutHolds.mockResolvedValue({ ok: true, value: { payoutStatus: 'ACTIVE', holds: [] } });
  });

  describe('when the athlete has entries', () => {
    it('shows one Add race link in the header', async () => {
      listOwnEntries.mockResolvedValue({
        ok: true,
        value: {
          items: [
            {
              raceEntryId: 'entry-1',
              raceName: 'HYROX Marseille',
              raceDate: '2026-11-01T08:00:00.000Z',
              timezone: 'Europe/Paris',
              division: 'SINGLE_OPEN_MEN',
              bibVerificationStatus: 'PENDING',
              resultStatus: null,
            },
          ],
        },
      });

      render(EntriesPage);
      await screen.findByRole('list', { name: 'Your race entries' });

      expect(screen.getAllByRole('link', { name: 'Add race' })).toHaveLength(1);
      expect(screen.getByRole('link', { name: 'Add race' })).toHaveAttribute('href', '/account/entries/new');
    });
  });

  describe('when the athlete has no entries', () => {
    it('shows one Add race link in the empty state', async () => {
      listOwnEntries.mockResolvedValue({ ok: true, value: { items: [] } });

      render(EntriesPage);
      await screen.findByText('You have no race entries yet.');

      expect(screen.getAllByRole('link', { name: 'Add race' })).toHaveLength(1);
    });
  });

  describe('when the entries fail to load', () => {
    it('still offers Add race', async () => {
      listOwnEntries.mockResolvedValue({ ok: false, status: 500, code: 'boom' });

      render(EntriesPage);
      await screen.findByRole('alert');

      expect(screen.getByRole('link', { name: 'Add race' })).toBeInTheDocument();
    });
  });
});
