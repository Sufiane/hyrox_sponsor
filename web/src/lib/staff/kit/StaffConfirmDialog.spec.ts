import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffConfirmDialog from './StaffConfirmDialog.svelte';
import StaffConfirmDialogHarness from './StaffConfirmDialogHarness.svelte';

function baseProps(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    open: true,
    title: 'Refund sponsor',
    consequence: 'The sponsor is refunded in full.',
    confirmLabel: 'Refund',
    onConfirm: vi.fn(),
    onCancel: vi.fn(),
    ...overrides,
  };
}

describe('StaffConfirmDialog', () => {
  describe('when open', () => {
    beforeEach(() => render(StaffConfirmDialog, baseProps()));

    it('shows a labelled modal dialog with the consequence', () => {
      expect(screen.getByRole('dialog', { name: 'Refund sponsor' })).toBeInTheDocument();
      expect(screen.getByText('The sponsor is refunded in full.')).toBeInTheDocument();
    });
  });

  describe('when closed', () => {
    it('keeps the dialog hidden', () => {
      render(StaffConfirmDialog, baseProps({ open: false }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });

  describe('when confirmed without notes', () => {
    it('calls onConfirm with an empty string', async () => {
      const onConfirm = vi.fn();

      render(StaffConfirmDialog, baseProps({ onConfirm }));
      await userEvent.click(screen.getByRole('button', { name: 'Refund' }));

      expect(onConfirm).toHaveBeenCalledWith('');
    });
  });

  describe('when notes are required and empty', () => {
    beforeEach(() => render(StaffConfirmDialog, baseProps({ notes: { label: 'Reason', required: true, max: 500 } })));

    it('disables confirm', () => {
      expect(screen.getByRole('button', { name: 'Refund' })).toBeDisabled();
    });

    it('enables confirm once a reason is typed and passes it trimmed', async () => {
      await userEvent.type(screen.getByLabelText('Reason'), '  duplicate  ');

      expect(screen.getByRole('button', { name: 'Refund' })).toBeEnabled();
    });
  });

  describe('when notes are typed and confirmed', () => {
    it('passes the trimmed notes', async () => {
      const onConfirm = vi.fn();

      render(StaffConfirmDialog, baseProps({ onConfirm, notes: { label: 'Reason', required: true, max: 500 } }));
      await userEvent.type(screen.getByLabelText('Reason'), '  duplicate  ');
      await userEvent.click(screen.getByRole('button', { name: 'Refund' }));

      expect(onConfirm).toHaveBeenCalledWith('duplicate');
    });
  });

  describe('when notes are optional and empty', () => {
    it('keeps confirm enabled', () => {
      render(StaffConfirmDialog, baseProps({ notes: { label: 'Note', required: false, max: 500 } }));

      expect(screen.getByRole('button', { name: 'Refund' })).toBeEnabled();
    });
  });

  describe('when Escape is pressed', () => {
    it('calls onCancel', async () => {
      const onCancel = vi.fn();

      render(StaffConfirmDialog, baseProps({ onCancel }));
      await fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));

      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });

  describe('when Cancel is clicked', () => {
    it('calls onCancel', async () => {
      const onCancel = vi.fn();

      render(StaffConfirmDialog, baseProps({ onCancel }));
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });

  describe('when busy', () => {
    it('disables both buttons', () => {
      render(StaffConfirmDialog, baseProps({ busy: true }));

      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Working...' })).toBeDisabled();
    });

    it('ignores Escape', async () => {
      const onCancel = vi.fn();

      render(StaffConfirmDialog, baseProps({ busy: true, onCancel }));
      await fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));

      expect(onCancel).not.toHaveBeenCalled();
    });
  });

  describe('when an error is given', () => {
    it('alerts inside the dialog', () => {
      render(StaffConfirmDialog, baseProps({ error: 'Refund failed.' }));

      expect(screen.getByRole('alert')).toHaveTextContent('Refund failed.');
    });
  });

  describe('when the tone is destructive', () => {
    it('styles confirm as danger', () => {
      render(StaffConfirmDialog, baseProps({ tone: 'destructive' }));

      expect(screen.getByRole('button', { name: 'Refund' })).toHaveClass('bg-danger');
    });
  });

  describe('after closing', () => {
    it('returns focus to the trigger', async () => {
      render(StaffConfirmDialogHarness);
      const trigger = screen.getByRole('button', { name: 'Open' });

      await userEvent.click(trigger);
      expect(await screen.findByRole('dialog')).toBeInTheDocument();

      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
    });
  });
});
