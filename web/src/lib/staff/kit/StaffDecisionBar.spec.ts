import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import type { ApiResult } from '../../results/api-result.ts';
import StaffDecisionBar from './StaffDecisionBar.svelte';

const OK: ApiResult<undefined> = { ok: true, value: undefined };

describe('StaffDecisionBar', () => {
  let approve: Mock<() => Promise<ApiResult<undefined>>>;
  let reject: Mock<(reason: string) => Promise<ApiResult<undefined>>>;
  let onReviewed: Mock<(outcome: 'approved' | 'rejected') => void>;
  let onStale: Mock<(code: string) => void>;

  function renderBar(): void {
    render(StaffDecisionBar, {
      resetKey: 'item-1',
      noun: 'bib',
      approve,
      reject,
      staleCodes: new Set(['gone']),
      errorMessage: (code: string) => `msg:${code}`,
      onReviewed,
      onStale,
    });
  }

  beforeEach(() => {
    approve = vi.fn<() => Promise<ApiResult<undefined>>>().mockResolvedValue(OK);
    reject = vi.fn<(reason: string) => Promise<ApiResult<undefined>>>().mockResolvedValue(OK);
    onReviewed = vi.fn<(outcome: 'approved' | 'rejected') => void>();
    onStale = vi.fn<(code: string) => void>();
  });

  describe('when Approve is clicked once', () => {
    it('arms the confirmation without submitting', async () => {
      renderBar();
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));

      expect(approve).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Confirm approve' })).toBeInTheDocument();
    });

    describe('and Cancel is clicked', () => {
      it('disarms', async () => {
        renderBar();
        await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
      });
    });
  });

  describe('when approval is confirmed', () => {
    it('approves and reports it', async () => {
      renderBar();
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(approve).toHaveBeenCalledTimes(1);
      expect(onReviewed).toHaveBeenCalledWith('approved');
    });
  });

  describe('when approval fails with a stale code', () => {
    it('calls onStale', async () => {
      approve.mockResolvedValue({ ok: false, status: 409, code: 'gone' });
      renderBar();
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(onStale).toHaveBeenCalledWith('gone');
      expect(onReviewed).not.toHaveBeenCalled();
    });
  });

  describe('when approval fails with another code', () => {
    it('shows the mapped message', async () => {
      approve.mockResolvedValue({ ok: false, status: 500, code: 'boom' });
      renderBar();
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('msg:boom');
    });
  });

  describe('when the request throws', () => {
    it('shows the request_failed message', async () => {
      approve.mockRejectedValue(new Error('network'));
      renderBar();
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('msg:request_failed');
    });
  });

  describe('when Reject is clicked', () => {
    beforeEach(async () => {
      renderBar();
      await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
    });

    it('opens the dialog with confirm disabled until a reason is typed', () => {
      expect(screen.getByRole('dialog', { name: 'Reject this bib' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reject bib' })).toBeDisabled();
    });

    describe('and a reason is confirmed', () => {
      it('rejects with the trimmed reason and reports it', async () => {
        await userEvent.type(screen.getByLabelText('Reason for rejection'), '  Blurry  ');
        await userEvent.click(screen.getByRole('button', { name: 'Reject bib' }));

        expect(reject).toHaveBeenCalledWith('Blurry');
        expect(onReviewed).toHaveBeenCalledWith('rejected');
      });
    });

    describe('and the server answers with a stale code', () => {
      it('calls onStale', async () => {
        reject.mockResolvedValue({ ok: false, status: 409, code: 'gone' });
        await userEvent.type(screen.getByLabelText('Reason for rejection'), 'Blurry');
        await userEvent.click(screen.getByRole('button', { name: 'Reject bib' }));

        expect(onStale).toHaveBeenCalledWith('gone');
      });
    });

    describe('and the server answers with another error', () => {
      it('keeps the dialog open with the message', async () => {
        reject.mockResolvedValue({ ok: false, status: 500, code: 'boom' });
        await userEvent.type(screen.getByLabelText('Reason for rejection'), 'Blurry');
        await userEvent.click(screen.getByRole('button', { name: 'Reject bib' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('msg:boom');
        expect(screen.getByRole('dialog')).toBeInTheDocument();
      });
    });

    describe('and Cancel is clicked', () => {
      it('closes without rejecting', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

        expect(reject).not.toHaveBeenCalled();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
    });
  });
});
