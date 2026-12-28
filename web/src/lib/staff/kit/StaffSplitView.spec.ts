import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffSplitViewHarness from './StaffSplitViewHarness.svelte';

describe('StaffSplitView', () => {
  describe('when nothing is selected', () => {
    beforeEach(() => render(StaffSplitViewHarness));

    it('shows the list', () => {
      expect(screen.getByText('The list')).toBeInTheDocument();
    });

    it('renders no detail content and no Back button', () => {
      expect(screen.queryByRole('heading', { name: /Detail/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Back to list' })).not.toBeInTheDocument();
    });

    it('keeps the detail pane silent for assistive tech', () => {
      expect(screen.getByLabelText('Detail')).toHaveAttribute('aria-live', 'off');
    });
  });

  describe('when an item is selected', () => {
    beforeEach(() => render(StaffSplitViewHarness, { initialKey: 'a' }));

    it('shows the detail and a Back button', () => {
      expect(screen.getByRole('heading', { name: 'Detail a' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Back to list' })).toBeInTheDocument();
    });

    it('does not steal focus on first render', () => {
      expect(screen.getByLabelText('Detail')).not.toHaveFocus();
    });
  });

  describe('when Back is clicked', () => {
    it('calls onBack', async () => {
      const onBack = vi.fn();

      render(StaffSplitViewHarness, { initialKey: 'a', onBack });
      await userEvent.click(screen.getByRole('button', { name: 'Back to list' }));

      expect(onBack).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the selection changes', () => {
    it('moves focus to the detail pane', async () => {
      render(StaffSplitViewHarness, { initialKey: 'a' });
      await userEvent.click(screen.getByRole('button', { name: 'Pick b' }));

      expect(screen.getByRole('heading', { name: 'Detail b' })).toBeInTheDocument();
      expect(screen.getByLabelText('Detail')).toHaveFocus();
    });
  });
});
