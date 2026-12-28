import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffFilterBar from './StaffFilterBar.svelte';

function renderBar(overrides: Record<string, unknown> = {}): void {
  render(StaffFilterBar, {
    query: '',
    onQuery: vi.fn(),
    onClear: vi.fn(),
    countLabel: '3 of 10 shown',
    ...overrides,
  });
}

describe('StaffFilterBar', () => {
  describe('when rendered', () => {
    beforeEach(() => renderBar());

    it('labels the search input', () => {
      expect(screen.getByRole('searchbox', { name: 'Search' })).toBeInTheDocument();
    });

    it('announces the count politely', () => {
      expect(screen.getByText('3 of 10 shown')).toHaveAttribute('aria-live', 'polite');
    });
  });

  describe('when a custom search label is given', () => {
    it('uses it', () => {
      renderBar({ searchLabel: 'Search athletes' });

      expect(screen.getByRole('searchbox', { name: 'Search athletes' })).toBeInTheDocument();
    });
  });

  describe('when the user types', () => {
    it('reports the query', async () => {
      const onQuery = vi.fn();

      renderBar({ onQuery });
      await userEvent.type(screen.getByRole('searchbox'), 'a');

      expect(onQuery).toHaveBeenCalledWith('a');
    });
  });

  describe('when no filter is active', () => {
    it('hides the clear button', () => {
      renderBar();

      expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument();
    });
  });

  describe('when the query is set', () => {
    it('shows the clear button and calls onClear', async () => {
      const onClear = vi.fn();

      renderBar({ query: 'adaeze', onClear });
      await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

      expect(onClear).toHaveBeenCalledTimes(1);
    });
  });

  describe('when a filter is active', () => {
    it('shows the clear button', () => {
      renderBar({ filterActive: true });

      expect(screen.getByRole('button', { name: 'Clear filters' })).toBeInTheDocument();
    });
  });
});
