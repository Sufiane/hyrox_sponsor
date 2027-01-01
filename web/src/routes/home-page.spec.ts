import { render, screen, within } from '@testing-library/svelte';
import HomePage from './+page.svelte';

const { fetchConnectStatus } = vi.hoisted(() => ({ fetchConnectStatus: vi.fn() }));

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

      render(HomePage, { data: { upcomingRaces: [] } });

      expect(await screen.findByText(/Your auctions will not open until payouts are set up/)).toBeInTheDocument();
    });
  });

  describe('when payouts are ready', () => {
    it('shows no banner', async () => {
      fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'READY', requirementsDue: null } });

      render(HomePage, { data: { upcomingRaces: [] } });

      await vi.waitFor(() => expect(fetchConnectStatus).toHaveBeenCalled());
      await Promise.resolve();

      expect(screen.queryByText(/Your auctions will not open/)).toBeNull();
    });
  });
});

describe('home page authenticated dashboard', () => {
  beforeEach(() => {
    fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'READY', requirementsDue: null } });
    session.status = 'authenticated';
    session.athlete = { id: 'a1', name: 'Sam Kim', emailVerified: true };
  });

  it('greets the athlete', () => {
    render(HomePage, { data: { upcomingRaces: [] } });

    expect(screen.getByRole('heading', { level: 1, name: 'Welcome, Sam Kim' })).toBeInTheDocument();
  });

  it('shows the quick search and a Find athletes shortcut', () => {
    render(HomePage, { data: { upcomingRaces: [] } });

    expect(screen.getByRole('search')).toHaveAttribute('action', '/athletes');
    expect(screen.getByRole('link', { name: 'Find athletes' })).toHaveAttribute('href', '/athletes');
  });

  it('links the account sections as shortcuts', () => {
    render(HomePage, { data: { upcomingRaces: [] } });

    const shortcuts = within(screen.getByRole('navigation', { name: 'Shortcuts' }));

    expect(shortcuts.getByRole('link', { name: 'My race entries' })).toHaveAttribute('href', '/account/entries');
    expect(shortcuts.getByRole('link', { name: 'Payouts' })).toHaveAttribute('href', '/account/payouts');
    expect(shortcuts.getByRole('link', { name: 'Sponsorship proof' })).toHaveAttribute('href', '/account/proofs');
    expect(shortcuts.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/account/profile');
    expect(shortcuts.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/account/privacy');
  });

  it('does not link to dev harnesses or duplicate the logout button', () => {
    render(HomePage, { data: { upcomingRaces: [] } });

    expect(screen.queryByRole('link', { name: /dev harness/i })).toBeNull();
    expect(document.querySelector('a[href^="/dev"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull();
  });
});

describe('home page anonymous visitor', () => {
  const RACE = {
    id: 'race 1',
    name: 'Hyrox Paris',
    location: 'Paris, France',
    date: '2099-05-01T08:00:00.000Z',
    timezone: 'Europe/Paris',
    resultCount: 0,
    verifiedCount: 0,
  };

  beforeEach(() => {
    session.status = 'anonymous';
    session.athlete = null;
  });

  afterEach(() => {
    session.status = 'authenticated';
    session.athlete = { id: 'a1', name: 'Sam Kim', emailVerified: true };
  });

  describe('when rendered', () => {
    beforeEach(() => {
      render(HomePage, { data: { upcomingRaces: [RACE] } });
    });

    it('states what the product is in the hero', () => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/body zone/i);
      expect(screen.getByText(/auction sponsorship space on their body/)).toBeInTheDocument();
    });

    it('explains the three steps in order', () => {
      const steps = within(screen.getByRole('region', { name: 'How it works' })).getAllByRole('listitem');

      expect(steps).toHaveLength(3);
      expect(steps[0]).toHaveTextContent('Race');
      expect(steps[1]).toHaveTextContent('Win the auction');
      expect(steps[2]).toHaveTextContent('Prove sponsorship');
    });

    it('offers athlete sign-up and browsing athletes', () => {
      expect(screen.getByRole('link', { name: 'Sign up as an athlete' })).toHaveAttribute('href', '/signup');
      expect(screen.getByRole('link', { name: 'Browse athletes to sponsor' })).toHaveAttribute('href', '/athletes');
      expect(screen.getByRole('search')).toHaveAttribute('action', '/athletes');
    });

    it('has a single primary call to action', () => {
      expect(screen.getAllByRole('link', { name: 'Sign up as an athlete' })).toHaveLength(1);
    });
  });

  describe('when there are upcoming races', () => {
    it('lists them linking to their results page', () => {
      render(HomePage, { data: { upcomingRaces: [RACE] } });

      const races = within(screen.getByRole('region', { name: 'Upcoming races' }));

      expect(races.getByRole('link', { name: /Hyrox Paris/ })).toHaveAttribute('href', '/results/race%201');
      expect(races.getByRole('link', { name: 'All races' })).toHaveAttribute('href', '/results');
    });
  });

  describe('when there are no upcoming races', () => {
    it('shows a friendly empty state linking to results', () => {
      render(HomePage, { data: { upcomingRaces: [] } });

      const races = within(screen.getByRole('region', { name: 'Upcoming races' }));

      expect(races.getByText(/No upcoming races are listed yet/)).toBeInTheDocument();
      expect(races.getByRole('link', { name: 'Browse race results' })).toHaveAttribute('href', '/results');
    });
  });

  describe('when the page data is missing', () => {
    it('still renders the empty state', () => {
      render(HomePage);

      expect(screen.getByText(/No upcoming races are listed yet/)).toBeInTheDocument();
    });
  });
});

describe('home page while the session is still being checked', () => {
  it('shows neither the dashboard nor the marketing content', () => {
    session.status = 'loading';
    session.athlete = null;

    render(HomePage, { data: { upcomingRaces: [] } });

    expect(screen.getByRole('status')).toHaveTextContent('Checking session');
    expect(screen.queryByRole('search')).toBeNull();
  });
});
