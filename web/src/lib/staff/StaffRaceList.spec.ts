import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffRaceList from './StaffRaceList.svelte';
import type { StaffRace } from './staff-race-types.ts';

function race(overrides: Partial<StaffRace> = {}): StaffRace {
  return {
    id: 'r1',
    name: 'Hyrox London',
    date: '2026-12-01T09:00:00.000Z',
    timezone: 'Europe/London',
    location: 'London',
    venue: 'Excel',
    country: 'GB',
    divisions: ['SINGLE_OPEN_MEN'],
    resultSource: 'MANUAL_PROOF',
    archivedAt: null,
    ...overrides,
  };
}

function renderList(races: StaffRace[], busyId: string | null = null): Record<string, ReturnType<typeof vi.fn>> {
  const handlers = { onEdit: vi.fn(), onArchive: vi.fn(), onUnarchive: vi.fn() };

  render(StaffRaceList, { races, busyId, ...handlers });

  return handlers;
}

describe('StaffRaceList', () => {
  describe('when there are no races', () => {
    it('shows the empty state', () => {
      renderList([]);

      expect(screen.getByText('No races yet.')).toBeInTheDocument();
    });
  });

  describe('when a race has a date', () => {
    it('shows the UTC instant', () => {
      renderList([race({ date: '2027-03-01T23:30:00.000Z', timezone: 'Asia/Tokyo' })]);

      expect(screen.getByText('2027-03-01 23:30 UTC')).toBeInTheDocument();
    });
  });

  describe('when a race is active', () => {
    it('offers edit and archive', async () => {
      const handlers = renderList([race()]);

      await userEvent.click(screen.getByRole('button', { name: 'Edit Hyrox London' }));
      await userEvent.click(screen.getByRole('button', { name: 'Archive Hyrox London' }));

      expect(handlers.onEdit).toHaveBeenCalledWith(race());
      expect(handlers.onArchive).toHaveBeenCalledWith(race());
      expect(screen.getByText('Active')).toBeInTheDocument();
    });
  });

  describe('when a race is archived', () => {
    it('offers only unarchive', async () => {
      const archived = race({ archivedAt: '2026-12-02T09:00:00.000Z' });
      const handlers = renderList([archived]);

      await userEvent.click(screen.getByRole('button', { name: 'Unarchive Hyrox London' }));

      expect(handlers.onUnarchive).toHaveBeenCalledWith(archived);
      expect(screen.queryByRole('button', { name: 'Edit Hyrox London' })).not.toBeInTheDocument();
    });
  });

  describe('when an action is in flight', () => {
    it('disables the buttons', () => {
      renderList([race()], 'r1');

      expect(screen.getByRole('button', { name: 'Archive Hyrox London' })).toBeDisabled();
    });
  });
});
