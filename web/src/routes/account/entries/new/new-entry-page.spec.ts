import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import NewEntryPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  goto: vi.fn(),
  logRace: vi.fn(),
  listRaces: vi.fn(),
  session: {
    status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading',
    athlete: { id: 'ath 1' } as { id: string } | null,
  },
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('../../../../lib/auth/session.svelte.ts', () => ({ session: mocks.session }));
vi.mock('../../../../lib/entries/authed-entry-api.ts', () => ({
  API_BASE_URL: 'http://api',
  authedEntryApi: (): object => ({ logRace: mocks.logRace }),
}));
vi.mock('../../../../lib/results/results-api.ts', () => ({
  createResultsApi: (): object => ({ listRaces: mocks.listRaces }),
}));

const RACE = {
  id: 'race-1',
  name: 'Hyrox Berlin',
  location: 'Berlin, Germany',
  date: '2027-03-14T08:00:00.000Z',
  timezone: 'Europe/Berlin',
  resultCount: 0,
  verifiedCount: 0,
};

describe('new entry page', () => {
  beforeEach(() => {
    mocks.goto.mockReset();
    mocks.logRace.mockReset();
    mocks.listRaces.mockReset();
    mocks.session.status = 'authenticated';
    mocks.session.athlete = { id: 'ath 1' };
    mocks.listRaces.mockResolvedValue({ ok: true, value: { items: [RACE], nextCursor: null } });
  });

  describe('when unauthenticated', () => {
    beforeEach(() => {
      mocks.session.status = 'anonymous';
    });

    it('redirects to login without loading the catalogue', async () => {
      render(NewEntryPage);

      await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith(expect.stringContaining('/login')));
      expect(mocks.listRaces).not.toHaveBeenCalled();
    });
  });

  describe('when authenticated', () => {
    it('shows the heading, breadcrumb back and the catalogue', async () => {
      render(NewEntryPage);

      expect(await screen.findByRole('heading', { name: 'Add a race' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'My entries' })).toHaveAttribute('href', '/account/entries');
      expect(await screen.findByRole('radio', { name: /Hyrox Berlin/ })).toBeInTheDocument();
    });

    it('logs the race for the signed in athlete and opens the entry', async () => {
      mocks.logRace.mockResolvedValue({ ok: true, value: { id: 'entry 7' } });
      const user = userEvent.setup();

      render(NewEntryPage);
      await user.click(await screen.findByRole('radio', { name: /Hyrox Berlin/ }));
      await user.selectOptions(screen.getByLabelText('Division'), 'SINGLE_OPEN_MEN');
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/account/entries/entry%207'));
      expect(mocks.logRace).toHaveBeenCalledWith('ath 1', expect.objectContaining({ name: 'Hyrox Berlin' }));
    });
  });

  describe('when the catalogue fails to load', () => {
    beforeEach(() => {
      mocks.listRaces.mockResolvedValue({ ok: false, status: 500, code: 'boom' });
    });

    it('shows the error and keeps the manual form usable', async () => {
      render(NewEntryPage);

      expect(await screen.findByText(/could not load the race list/)).toBeInTheDocument();
      expect(screen.getByLabelText('Race name')).toBeInTheDocument();
    });

    it('retries on request', async () => {
      render(NewEntryPage);
      await screen.findByText(/could not load the race list/);
      mocks.listRaces.mockResolvedValue({ ok: true, value: { items: [RACE], nextCursor: null } });
      await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByRole('radio', { name: /Hyrox Berlin/ })).toBeInTheDocument();
    });
  });

  describe('when more races exist', () => {
    it('loads the next page and appends it', async () => {
      mocks.listRaces.mockResolvedValueOnce({ ok: true, value: { items: [RACE], nextCursor: 'c2' } });
      mocks.listRaces.mockResolvedValueOnce({
        ok: true,
        value: { items: [{ ...RACE, id: 'race-2', name: 'Hyrox Paris' }], nextCursor: null },
      });

      render(NewEntryPage);
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Load more races' }));

      expect(await screen.findByRole('radio', { name: /Hyrox Paris/ })).toBeInTheDocument();
      expect(mocks.listRaces).toHaveBeenLastCalledWith('c2');
      expect(screen.getByRole('radio', { name: /Hyrox Berlin/ })).toBeInTheDocument();
    });
  });

  describe('when the athlete profile is not loaded yet', () => {
    it('asks to sign in again instead of posting', async () => {
      mocks.session.athlete = null;
      const user = userEvent.setup();

      render(NewEntryPage);
      await user.click(await screen.findByRole('radio', { name: /Hyrox Berlin/ }));
      await user.selectOptions(screen.getByLabelText('Division'), 'SINGLE_OPEN_MEN');
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      expect(await screen.findByText('Sign in again to continue.')).toBeInTheDocument();
      expect(mocks.logRace).not.toHaveBeenCalled();
    });
  });
});
