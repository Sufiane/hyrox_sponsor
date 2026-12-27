import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import FloorPricesPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  goto: vi.fn(),
  fetchImpl: vi.fn(),
  listOwnEntries: vi.fn(),
  search: '',
  session: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading' },
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/state', () => ({
  page: {
    get url(): URL {
      return new URL(`http://localhost/account/floor-prices${mocks.search}`);
    },
  },
}));
vi.mock('../../../lib/results/authed-results-api.ts', () => ({
  authedResultSubmitApi: (): object => ({ listOwnEntries: mocks.listOwnEntries }),
}));
vi.mock('../../../lib/auth/session.svelte.ts', () => ({ session: mocks.session }));
vi.mock('../../../lib/auth/authed-fetch.ts', () => ({ createAuthedFetch: (): typeof fetch => mocks.fetchImpl }));
vi.mock('../../../lib/body-zones/capability.ts', () => ({
  readDeviceSignals: (): object => ({}),
  chooseSpotlightMode: (): string => 'svg',
  prefersReducedMotion: (): boolean => false,
}));

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('floor prices page', () => {
  beforeEach(() => {
    mocks.goto.mockReset();
    mocks.fetchImpl.mockReset();
    mocks.listOwnEntries.mockReset();
    mocks.listOwnEntries.mockResolvedValue({ ok: true, value: { items: [] } });
    mocks.search = '';
    mocks.session.status = 'authenticated';
  });

  describe('when unauthenticated', () => {
    beforeEach(() => {
      mocks.session.status = 'anonymous';
    });

    it('redirects to login', async () => {
      render(FloorPricesPage);

      await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith(expect.stringContaining('/login')));
    });

    it('does not load prices', () => {
      render(FloorPricesPage);

      expect(mocks.fetchImpl).not.toHaveBeenCalled();
    });
  });

  describe('when authenticated', () => {
    beforeEach(() => {
      mocks.fetchImpl.mockImplementation(async (url: string, init: RequestInit) => {
        if (init.method === 'PUT') {
          return jsonResponse({ zone: 'LEFT_PEC', floorPriceCents: 4000, isDefault: false });
        }

        return jsonResponse({ prices: [{ zone: 'LEFT_PEC', floorPriceCents: 2500, isDefault: false }] });
      });
    });

    it('uses the spotlight zone picker', async () => {
      render(FloorPricesPage);

      expect(await screen.findByTestId('body-zone-spotlight')).toBeInTheDocument();
    });

    it('prompts to choose a zone before one is selected', async () => {
      render(FloorPricesPage);

      expect(await screen.findByText('Choose a zone on the map.')).toBeInTheDocument();
    });

    describe('when a zone is selected from the list', () => {
      it('shows the saved price in the panel', async () => {
        const user = userEvent.setup();

        render(FloorPricesPage);
        await user.click(await screen.findByRole('button', { name: /Left pec/i }));

        expect(await screen.findByLabelText(/left pec floor price/i)).toHaveValue('25');
      });

      it('saves a new price and keeps it as the saved value', async () => {
        const user = userEvent.setup();

        render(FloorPricesPage);
        await user.click(await screen.findByRole('button', { name: /Left pec/i }));

        const input = await screen.findByLabelText(/left pec floor price/i);

        await waitFor(() => expect(input).toHaveValue('25'));
        await user.clear(input);
        await user.type(input, '40');
        await user.click(screen.getByRole('button', { name: 'Save' }));

        expect(await screen.findByText(/Saved/)).toBeInTheDocument();
        expect(mocks.fetchImpl).toHaveBeenCalledWith(
          expect.stringContaining('/zone-floor-prices/LEFT_PEC'),
          expect.objectContaining({ method: 'PUT', body: JSON.stringify({ floorPriceCents: 4000 }) }),
        );
        expect(screen.getByLabelText(/left pec floor price/i)).toHaveValue('40');
      });
    });
  });

  describe('when loading prices fails', () => {
    it('shows an alert', async () => {
      mocks.fetchImpl.mockResolvedValue(jsonResponse({ message: 'boom' }, 500));

      render(FloorPricesPage);

      expect(await screen.findByRole('alert')).toHaveTextContent('Could not load prices.');
    });
  });
});

describe('floor prices entry context', () => {
  const ENTRY = {
    raceEntryId: 'entry-1',
    raceName: 'Hyrox Berlin',
    raceDate: '2027-03-14T08:00:00.000Z',
    timezone: 'Europe/Berlin',
    division: 'SINGLE_OPEN_MEN',
    bibVerificationStatus: 'PENDING',
    resultStatus: null,
  };

  beforeEach(() => {
    mocks.goto.mockReset();
    mocks.fetchImpl.mockReset();
    mocks.fetchImpl.mockResolvedValue(jsonResponse({ prices: [] }));
    mocks.listOwnEntries.mockReset();
    mocks.session.status = 'authenticated';
  });

  describe('when there is no entry param', () => {
    it('shows no banner and does not list entries', async () => {
      mocks.search = '';

      render(FloorPricesPage);
      await screen.findByTestId('body-zone-spotlight');

      expect(screen.queryByRole('complementary', { name: 'Entry context' })).toBeNull();
      expect(mocks.listOwnEntries).not.toHaveBeenCalled();
    });
  });

  describe('when the entry exists', () => {
    it('shows the banner with a link back to the entry', async () => {
      mocks.search = '?entry=entry-1';
      mocks.listOwnEntries.mockResolvedValue({ ok: true, value: { items: [ENTRY] } });

      render(FloorPricesPage);

      expect(
        await screen.findByText('These prices apply to all your races, not just Hyrox Berlin.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to entry' })).toHaveAttribute('href', '/account/entries/entry-1');
    });
  });

  describe('when the entry id is unknown', () => {
    it('shows no banner', async () => {
      mocks.search = '?entry=nope';
      mocks.listOwnEntries.mockResolvedValue({ ok: true, value: { items: [ENTRY] } });

      render(FloorPricesPage);
      await waitFor(() => expect(mocks.listOwnEntries).toHaveBeenCalled());

      expect(screen.queryByRole('complementary', { name: 'Entry context' })).toBeNull();
    });
  });

  describe('when listing entries fails', () => {
    it('shows no banner and no error', async () => {
      mocks.search = '?entry=entry-1';
      mocks.listOwnEntries.mockResolvedValue({ ok: false, status: 500, code: 'boom' });

      render(FloorPricesPage);
      await waitFor(() => expect(mocks.listOwnEntries).toHaveBeenCalled());
      await screen.findByTestId('body-zone-spotlight');

      expect(screen.queryByRole('complementary', { name: 'Entry context' })).toBeNull();
      expect(screen.queryByText(/Could not load prices/)).toBeNull();
    });
  });
});
