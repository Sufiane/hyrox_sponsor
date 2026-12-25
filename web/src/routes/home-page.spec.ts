import { render, screen } from '@testing-library/svelte';
import HomePage from './+page.svelte';

const { fetchConnectStatus } = vi.hoisted(() => ({ fetchConnectStatus: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

const { session } = vi.hoisted(() => ({
  session: { status: 'authenticated', athlete: { id: 'a1', name: 'Sam Kim', emailVerified: true } } as {
    status: string;
    athlete: { id: string; name: string; emailVerified: boolean } | null;
  },
}));

vi.mock('../lib/auth/session.svelte.ts', () => ({ session }));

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

describe('home page athlete search', () => {
  beforeEach(() => {
    fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'READY', requirementsDue: null } });
  });

  afterEach(() => {
    session.status = 'authenticated';
    session.athlete = { id: 'a1', name: 'Sam Kim', emailVerified: true };
  });

  describe('when authenticated', () => {
    it('shows the quick search and a Find athletes nav card', () => {
      render(HomePage);

      expect(screen.getByRole('search')).toHaveAttribute('action', '/athletes');
      expect(screen.getByRole('link', { name: 'Find athletes' })).toHaveAttribute('href', '/athletes');
    });
  });

  describe('when anonymous', () => {
    it('shows the quick search and a Find athletes link', () => {
      session.status = 'anonymous';
      session.athlete = null;

      render(HomePage);

      expect(screen.getByRole('search')).toHaveAttribute('action', '/athletes');
      expect(screen.getByRole('link', { name: 'Find athletes' })).toHaveAttribute('href', '/athletes');
    });
  });

  describe('when the session is still being checked', () => {
    it('shows neither', () => {
      session.status = 'unknown';
      session.athlete = null;

      render(HomePage);

      expect(screen.queryByRole('search')).toBeNull();
      expect(screen.queryByRole('link', { name: 'Find athletes' })).toBeNull();
    });
  });
});
