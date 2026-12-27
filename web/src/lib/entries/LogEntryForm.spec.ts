import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'svelte';
import LogEntryForm from './LogEntryForm.svelte';
import type { PublicRaceListItem } from '../results/results-types.ts';

const RACE: PublicRaceListItem = {
  id: 'race-1',
  name: 'Hyrox Berlin',
  location: 'Berlin, Germany',
  date: '2027-03-14T08:00:00.000Z',
  timezone: 'Europe/Berlin',
  resultCount: 0,
  verifiedCount: 0,
};

function props(overrides: Partial<ComponentProps<typeof LogEntryForm>> = {}): ComponentProps<typeof LogEntryForm> {
  return {
    races: [RACE],
    hasMore: false,
    catalogueLoading: false,
    catalogueError: null,
    onloadmore: vi.fn(),
    onretry: vi.fn(),
    submitEntry: vi.fn().mockResolvedValue({ ok: true, value: { id: 'entry-9' } }),
    onlogged: vi.fn(),
    ...overrides,
  };
}

async function chooseDivision(): Promise<void> {
  await userEvent.setup().selectOptions(screen.getByLabelText('Division'), 'SINGLE_OPEN_MEN');
}

describe('LogEntryForm', () => {
  describe('when a catalogue race is chosen', () => {
    it('submits the catalogue race untouched with the division', async () => {
      const submitEntry = vi.fn().mockResolvedValue({ ok: true, value: { id: 'entry-9' } });
      const onlogged = vi.fn();
      const user = userEvent.setup();

      render(LogEntryForm, props({ submitEntry, onlogged }));
      await user.click(screen.getByRole('radio', { name: /Hyrox Berlin/ }));
      await chooseDivision();
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      await waitFor(() => expect(onlogged).toHaveBeenCalledWith('entry-9'));
      expect(submitEntry).toHaveBeenCalledWith({
        name: 'Hyrox Berlin',
        location: 'Berlin, Germany',
        date: '2027-03-14T08:00:00.000Z',
        timezone: 'Europe/Berlin',
        division: 'SINGLE_OPEN_MEN',
      });
    });

    it('shows a summary with an edit escape', async () => {
      const user = userEvent.setup();

      render(LogEntryForm, props());
      await user.click(screen.getByRole('radio', { name: /Hyrox Berlin/ }));

      expect(screen.getByRole('region', { name: 'Selected race' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Edit details' }));

      expect(screen.getByLabelText('Race name')).toHaveValue('Hyrox Berlin');
      expect(screen.getByLabelText('Time zone')).toHaveValue('Europe/Berlin');
    });
  });

  describe('when entering a race manually', () => {
    it('submits an ISO instant with the zone offset', async () => {
      const submitEntry = vi.fn().mockResolvedValue({ ok: true, value: { id: 'entry-9' } });
      const user = userEvent.setup();

      render(LogEntryForm, props({ submitEntry }));
      await user.click(screen.getByRole('button', { name: "My race isn't listed" }));
      await user.type(screen.getByLabelText('Race name'), '  Hyrox Paris ');
      await user.type(screen.getByLabelText('Location'), 'Paris, France');
      await user.type(screen.getByLabelText('Race date'), '2027-06-05');
      await user.clear(screen.getByLabelText('Time zone'));
      await user.type(screen.getByLabelText('Time zone'), 'Europe/Paris');
      await chooseDivision();
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      await waitFor(() => expect(submitEntry).toHaveBeenCalled());
      expect(submitEntry).toHaveBeenCalledWith({
        name: 'Hyrox Paris',
        location: 'Paris, France',
        date: '2027-06-05T08:00:00+02:00',
        timezone: 'Europe/Paris',
        division: 'SINGLE_OPEN_MEN',
      });
    });
  });

  describe('when the catalogue is empty', () => {
    it('shows the manual fields without a toggle', () => {
      render(LogEntryForm, props({ races: [] }));

      expect(screen.getByLabelText('Race name')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Pick from the list instead' })).toBeNull();
    });
  });

  describe('when the catalogue failed to load', () => {
    it('keeps the manual form usable', () => {
      render(LogEntryForm, props({ races: [], catalogueError: 'Could not load races.' }));

      expect(screen.getByLabelText('Race name')).toBeInTheDocument();
    });
  });

  describe('when fields are invalid', () => {
    it('shows linked errors and focuses the first invalid field', async () => {
      const submitEntry = vi.fn();
      const user = userEvent.setup();

      render(LogEntryForm, props({ races: [], submitEntry }));
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      const name = screen.getByLabelText('Race name');

      expect(name).toHaveFocus();
      expect(name).toHaveAttribute('aria-invalid', 'true');
      expect(name).toHaveAccessibleDescription('Enter the race name.');
      expect(submitEntry).not.toHaveBeenCalled();
    });

    it('asks to choose a race when none is picked', async () => {
      const user = userEvent.setup();

      render(LogEntryForm, props());
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      expect(screen.getByText('Choose a race from the list or add your own.')).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Pick your race' })).toHaveFocus();
    });
  });

  describe('when the server reports a date conflict', () => {
    it('shows the message in an alert and stays on the form', async () => {
      const submitEntry = vi.fn().mockResolvedValue({ ok: false, status: 409, code: 'race_entry_date_conflict' });
      const onlogged = vi.fn();
      const user = userEvent.setup();

      render(LogEntryForm, props({ submitEntry, onlogged }));
      await user.click(screen.getByRole('radio', { name: /Hyrox Berlin/ }));
      await chooseDivision();
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'You already have an entry for this race on that date.',
      );
      expect(onlogged).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Add race' })).toBeEnabled();
    });
  });

  describe('when the request throws', () => {
    it('shows a network message', async () => {
      const submitEntry = vi.fn().mockRejectedValue(new Error('offline'));
      const user = userEvent.setup();

      render(LogEntryForm, props({ submitEntry }));
      await user.click(screen.getByRole('radio', { name: /Hyrox Berlin/ }));
      await chooseDivision();
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/could not reach the server/i);
    });
  });

  describe('when the submit is in flight', () => {
    it('disables the button and marks it busy', async () => {
      const submitEntry = vi.fn().mockReturnValue(new Promise(() => {}));
      const user = userEvent.setup();

      render(LogEntryForm, props({ submitEntry }));
      await user.click(screen.getByRole('radio', { name: /Hyrox Berlin/ }));
      await chooseDivision();
      await user.click(screen.getByRole('button', { name: 'Add race' }));

      const button = await screen.findByRole('button', { name: 'Adding race...' });

      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
    });
  });
});
