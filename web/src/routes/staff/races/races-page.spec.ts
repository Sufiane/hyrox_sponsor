import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import StaffRacesPage from './+page.svelte';

const { api, goto, staffSession } = vi.hoisted(() => ({
  api: { list: vi.fn(), create: vi.fn(), update: vi.fn(), archive: vi.fn(), unarchive: vi.fn() },
  goto: vi.fn(),
  staffSession: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading', staff: null },
}));

vi.mock('$app/navigation', () => ({ goto }));
vi.mock('../../../lib/staff/staff-session.svelte.ts', () => ({ staffSession }));
vi.mock('../../../lib/staff/authed-staff-race-api.ts', () => ({ authedStaffRaceApi: (): object => api }));

function race(id: string, name: string, archivedAt: string | null = null): object {
  return {
    id,
    name,
    date: '2026-12-01T09:00:00.000Z',
    timezone: 'Europe/London',
    location: 'London',
    venue: 'Excel',
    country: 'GB',
    divisions: ['SINGLE_OPEN_MEN'],
    resultSource: 'MANUAL_PROOF',
    archivedAt,
  };
}

async function settle(): Promise<void> {
  for (let round = 0; round < 10; round++) {
    await tick();
    await Promise.resolve();
  }
}

describe('staff races page', () => {
  beforeEach(() => {
    Object.values(api).forEach((mock) => mock.mockReset());
    goto.mockReset();
    api.list.mockResolvedValue({ ok: true, value: [race('r1', 'Hyrox London')] });
    api.archive.mockResolvedValue({ ok: true, value: undefined });
    api.create.mockResolvedValue({ ok: true, value: race('r2', 'Hyrox Paris') });
    staffSession.status = 'authenticated';
  });

  describe('when the staff session is authenticated', () => {
    it('loads the active races once', async () => {
      render(StaffRacesPage);

      expect(await screen.findByText('Hyrox London')).toBeInTheDocument();
      await settle();

      expect(api.list).toHaveBeenCalledTimes(1);
      expect(api.list).toHaveBeenCalledWith(false);
    });
  });

  describe('when the list fails to load', () => {
    it('shows a retryable error', async () => {
      api.list.mockResolvedValue({ ok: false, status: 500, code: 'request_failed' });
      render(StaffRacesPage);

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server');
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });
  });

  describe('when show archived is toggled', () => {
    it('reloads including archived races', async () => {
      render(StaffRacesPage);
      await screen.findByText('Hyrox London');

      await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));

      expect(api.list).toHaveBeenLastCalledWith(true);
    });
  });

  describe('when a race is archived', () => {
    it('confirms and refreshes the list', async () => {
      render(StaffRacesPage);
      await screen.findByText('Hyrox London');

      await userEvent.click(screen.getByRole('button', { name: 'Archive Hyrox London' }));
      await settle();

      expect(api.archive).toHaveBeenCalledWith('r1');
      expect(screen.getByText('Race archived.')).toBeInTheDocument();
      expect(api.list).toHaveBeenCalledTimes(2);
    });

    describe('when the server rejects it', () => {
      it('shows the friendly message', async () => {
        api.archive.mockResolvedValue({ ok: false, status: 409, code: 'race_already_archived' });
        render(StaffRacesPage);
        await screen.findByText('Hyrox London');

        await userEvent.click(screen.getByRole('button', { name: 'Archive Hyrox London' }));
        await settle();

        expect(screen.getByText(/This race is already archived\./)).toBeInTheDocument();
      });
    });
  });

  describe('when creating a race', () => {
    it('submits the form and refreshes the list', async () => {
      render(StaffRacesPage);
      await screen.findByText('Hyrox London');

      await userEvent.click(screen.getByRole('button', { name: 'New race' }));
      await userEvent.type(screen.getByLabelText('Name'), 'Hyrox Paris');
      await userEvent.type(screen.getByLabelText('Start (UTC, not local time)'), '2026-12-05T10:00');
      await userEvent.type(screen.getByLabelText('Timezone'), 'Europe/Paris');
      await userEvent.type(screen.getByLabelText('Location'), 'Paris');
      await userEvent.type(screen.getByLabelText('Venue'), 'Porte de Versailles');
      await userEvent.selectOptions(screen.getByLabelText('Country'), 'FR');
      await userEvent.click(screen.getByRole('checkbox', { name: 'Single Open Men' }));
      await userEvent.click(screen.getByRole('button', { name: 'Create race' }));
      await settle();

      expect(api.create).toHaveBeenCalledWith({
        name: 'Hyrox Paris',
        date: '2026-12-05T10:00:00.000Z',
        timezone: 'Europe/Paris',
        location: 'Paris',
        venue: 'Porte de Versailles',
        country: 'FR',
        divisions: ['SINGLE_OPEN_MEN'],
        resultSource: 'MANUAL_PROOF',
      });
      expect(screen.getByText('Race created.')).toBeInTheDocument();
    });

    describe('when no division is picked', () => {
      it('blocks submit with a message', async () => {
        render(StaffRacesPage);
        await screen.findByText('Hyrox London');
        await userEvent.click(screen.getByRole('button', { name: 'New race' }));
        await userEvent.type(screen.getByLabelText('Name'), 'X');
        await userEvent.type(screen.getByLabelText('Start (UTC, not local time)'), '2026-12-05T10:00');
        await userEvent.type(screen.getByLabelText('Timezone'), 'Europe/Paris');
        await userEvent.type(screen.getByLabelText('Location'), 'Paris');
        await userEvent.type(screen.getByLabelText('Venue'), 'Hall');
        await userEvent.selectOptions(screen.getByLabelText('Country'), 'FR');
        await userEvent.click(screen.getByRole('button', { name: 'Create race' }));

        expect(screen.getByRole('alert')).toHaveTextContent('Pick at least one division.');
        expect(api.create).not.toHaveBeenCalled();
      });
    });
  });

  describe('when list responses arrive out of order', () => {
    it('keeps the latest request', async () => {
      let resolveFirst: (value: unknown) => void = () => undefined;

      api.list
        .mockImplementationOnce(() => new Promise((resolve) => (resolveFirst = resolve)))
        .mockResolvedValueOnce({ ok: true, value: [race('r9', 'Newest Race')] });
      render(StaffRacesPage);
      await settle();
      await userEvent.click(screen.getByRole('checkbox', { name: 'Show archived' }));
      await settle();
      resolveFirst({ ok: true, value: [race('r1', 'Stale Race')] });
      await settle();

      expect(screen.getByText('Newest Race')).toBeInTheDocument();
      expect(screen.queryByText('Stale Race')).not.toBeInTheDocument();
    });
  });

  describe('when editing a legacy race with no venue, country or divisions', () => {
    it('saves a changed name without requiring them', async () => {
      api.list.mockResolvedValue({
        ok: true,
        value: [{ ...race('r1', 'Old Race'), venue: null, country: null, divisions: [] }],
      });
      api.update.mockResolvedValue({ ok: true, value: race('r1', 'Old Race 2') });
      render(StaffRacesPage);
      await screen.findByText('Old Race');

      await userEvent.click(screen.getByRole('button', { name: 'Edit Old Race' }));
      await userEvent.type(screen.getByLabelText('Name'), ' 2');
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      await settle();

      expect(api.update).toHaveBeenCalledWith('r1', { name: 'Old Race 2' });
    });
  });

  describe('when editing a race', () => {
    it('sends only the changed fields', async () => {
      api.update.mockResolvedValue({ ok: true, value: race('r1', 'Hyrox London') });
      render(StaffRacesPage);
      await screen.findByText('Hyrox London');

      await userEvent.click(screen.getByRole('button', { name: 'Edit Hyrox London' }));
      await userEvent.clear(screen.getByLabelText('Venue'));
      await userEvent.type(screen.getByLabelText('Venue'), 'Olympia');
      await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
      await settle();

      expect(api.update).toHaveBeenCalledWith('r1', { venue: 'Olympia' });
      expect(screen.getByText('Race updated.')).toBeInTheDocument();
    });

    describe('when the server rejects the edit', () => {
      it('shows the error inside the form', async () => {
        api.update.mockResolvedValue({ ok: false, status: 409, code: 'race_has_entries' });
        render(StaffRacesPage);
        await screen.findByText('Hyrox London');

        await userEvent.click(screen.getByRole('button', { name: 'Edit Hyrox London' }));
        await userEvent.clear(screen.getByLabelText('Name'));
        await userEvent.type(screen.getByLabelText('Name'), 'Renamed');
        await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
        await settle();

        expect(screen.getByRole('alert')).toHaveTextContent('cannot change once athletes have entries');
      });
    });
  });
});
