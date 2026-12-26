import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import FloorPricesPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  goto: vi.fn(),
  fetchImpl: vi.fn(),
  session: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading' },
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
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
