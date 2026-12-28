import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffStateMessage from './StaffStateMessage.svelte';

describe('StaffStateMessage', () => {
  describe('when loading', () => {
    it('announces politely with the message', () => {
      render(StaffStateMessage, { variant: 'loading', message: 'Loading bibs...' });

      expect(screen.getByRole('status')).toHaveTextContent('Loading bibs...');
    });
  });

  describe('when empty', () => {
    beforeEach(() => render(StaffStateMessage, { variant: 'empty', message: 'No bibs.' }));

    it('announces politely with the message', () => {
      expect(screen.getByRole('status')).toHaveTextContent('No bibs.');
    });

    it('offers no retry', () => {
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });
  });

  describe('when in error', () => {
    describe('and a retry handler is given', () => {
      it('alerts and calls it on Retry', async () => {
        const onRetry = vi.fn();

        render(StaffStateMessage, { variant: 'error', message: 'Could not load.', onRetry });
        await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

        expect(screen.getByRole('alert')).toHaveTextContent('Could not load.');
        expect(onRetry).toHaveBeenCalledTimes(1);
      });
    });

    describe('and no retry handler is given', () => {
      it('alerts without a Retry button', () => {
        render(StaffStateMessage, { variant: 'error', message: 'Could not load.' });

        expect(screen.getByRole('alert')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
      });
    });
  });
});
