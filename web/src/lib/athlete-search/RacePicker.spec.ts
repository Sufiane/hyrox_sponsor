import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import RacePicker from './RacePicker.svelte';
import { raceItem } from './test-fixtures.ts';

describe('RacePicker', () => {
  const onchange = vi.fn();
  const races = [
    raceItem(),
    raceItem({ id: 'r2', name: 'Hyrox London', location: 'London', timezone: 'Europe/London' }),
  ];

  beforeEach(() => {
    onchange.mockReset();
  });

  it('is a labelled select named raceId with All races first', () => {
    render(RacePicker, { races, raceId: null, onchange });

    const select = screen.getByLabelText('Race');
    const labels = screen.getAllByRole('option').map((option) => option.textContent);

    expect(select).toHaveAttribute('name', 'raceId');
    expect(select).toHaveValue('');
    expect(labels).toEqual(['All races', 'Hyrox Berlin - 10 May 2026, Berlin', 'Hyrox London - 10 May 2026, London']);
  });

  describe('when a race is selected in params', () => {
    it('preselects it', () => {
      render(RacePicker, { races, raceId: 'r2', onchange });

      expect(screen.getByLabelText('Race')).toHaveValue('r2');
    });
  });

  describe('when the user picks a race', () => {
    it('reports its id', async () => {
      render(RacePicker, { races, raceId: null, onchange });

      await userEvent.selectOptions(screen.getByLabelText('Race'), 'r2');

      expect(onchange).toHaveBeenCalledWith('r2');
    });
  });

  describe('when the user picks all races', () => {
    it('reports null', async () => {
      render(RacePicker, { races, raceId: 'r1', onchange });

      await userEvent.selectOptions(screen.getByLabelText('Race'), '');

      expect(onchange).toHaveBeenCalledWith(null);
    });
  });
});
