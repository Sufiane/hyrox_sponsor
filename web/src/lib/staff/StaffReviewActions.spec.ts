import { fireEvent, render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import StaffReviewActions from './StaffReviewActions.svelte';
import type { StaffProofApi } from './staff-proof-api.ts';
import type { StaffProofItem } from './staff-proof-types.ts';

function item(overrides: Partial<StaffProofItem> = {}): StaffProofItem {
  return {
    auctionId: 'a1',
    athleteId: 'athlete-1',
    athleteName: 'Adaeze Obi',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    zone: 'LEFT_PEC',
    bibNumber: '1234',
    mediaKey: 'sponsorship-proofs/a1/x.jpg',
    mediaKind: 'PHOTO',
    contentType: 'image/jpeg',
    sizeBytes: 2_621_440,
    submittedAt: '2026-12-05T09:00:00.000Z',
    proofDeadlineAt: '2026-12-07T12:00:00.000Z',
    ...overrides,
  };
}

describe('StaffReviewActions', () => {
  let approve: Mock<StaffProofApi['approve']>;
  let reject: Mock<StaffProofApi['reject']>;
  let onReviewed: Mock<(outcome: 'approved' | 'rejected') => void>;
  let onStale: Mock<(code: string) => void>;

  function api(): StaffProofApi {
    return {
      listAwaitingReview: vi.fn<StaffProofApi['listAwaitingReview']>().mockResolvedValue({
        ok: true,
        value: { items: [], pendingTotal: 0 },
      }),
      getMediaUrl: vi
        .fn<StaffProofApi['getMediaUrl']>()
        .mockResolvedValue({ ok: false, status: 502, code: 'request_failed' }),
      approve,
      reject,
    };
  }

  function renderActions(): void {
    render(StaffReviewActions, { item: item(), api: api(), onReviewed, onStale });
  }

  beforeEach(() => {
    approve = vi.fn<StaffProofApi['approve']>().mockResolvedValue({ ok: true, value: undefined });
    reject = vi.fn<StaffProofApi['reject']>().mockResolvedValue({ ok: true, value: undefined });
    onReviewed = vi.fn<(outcome: 'approved' | 'rejected') => void>();
    onStale = vi.fn<(code: string) => void>();
  });

  describe('when approve is clicked once', () => {
    it('arms the confirm without submitting', async () => {
      const user = userEvent.setup();

      renderActions();
      await user.click(screen.getByRole('button', { name: 'Approve' }));

      expect(screen.getByRole('button', { name: 'Approve?' })).toBeInTheDocument();
      expect(approve).not.toHaveBeenCalled();
    });
  });

  describe('when approve is confirmed', () => {
    it('submits the media key and reports approved', async () => {
      const user = userEvent.setup();

      renderActions();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      await user.click(screen.getByRole('button', { name: 'Approve?' }));

      expect(approve).toHaveBeenCalledWith('a1', 'sponsorship-proofs/a1/x.jpg');
      expect(onReviewed).toHaveBeenCalledWith('approved');
      expect(await screen.findByRole('status')).toHaveTextContent('Approved.');
    });
  });

  describe('when the reject reason is empty', () => {
    it('shows a field error and disables submit', () => {
      renderActions();

      expect(screen.getByLabelText('Reason for rejection')).toHaveAttribute('maxlength', '500');
      expect(screen.getByText('A reason is required to reject this proof.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
      expect(reject).not.toHaveBeenCalled();
    });
  });

  describe('when the reject reason is blank spaces', () => {
    it('shows a field error and disables submit', async () => {
      const user = userEvent.setup();

      renderActions();
      await user.type(screen.getByLabelText('Reason for rejection'), '   ');

      expect(screen.getByText('A reason is required to reject this proof.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
      expect(reject).not.toHaveBeenCalled();
    });
  });

  describe('when the reject reason is overlong', () => {
    it('shows a field error and disables submit', async () => {
      renderActions();

      const textarea = screen.getByLabelText('Reason for rejection');

      textarea.removeAttribute('maxlength');
      fireEvent.input(textarea, { target: { value: 'x'.repeat(501) } });

      expect(screen.getByText('Check the details and try again.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
      expect(reject).not.toHaveBeenCalled();
    });
  });

  describe('when the reject reason is valid', () => {
    it('submits the trimmed reason and reports rejected', async () => {
      const user = userEvent.setup();

      renderActions();
      await user.type(screen.getByLabelText('Reason for rejection'), '  Photo is blurry  ');

      expect(screen.getByRole('button', { name: 'Reject' })).toBeEnabled();
      await user.click(screen.getByRole('button', { name: 'Reject' }));

      expect(reject).toHaveBeenCalledWith('a1', 'sponsorship-proofs/a1/x.jpg', 'Photo is blurry');
      expect(onReviewed).toHaveBeenCalledWith('rejected');
      expect(await screen.findByRole('status')).toHaveTextContent('Rejected.');
    });
  });

  describe.each([
    'proof_not_found',
    'proof_not_pending',
    'proof_not_awaiting',
    'proof_media_changed',
    'proof_review_conflict',
  ])('when approve returns %s', (code) => {
    it('reports stale without success', async () => {
      const user = userEvent.setup();

      approve.mockResolvedValue({ ok: false, status: 409, code });
      renderActions();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      await user.click(screen.getByRole('button', { name: 'Approve?' }));

      expect(onStale).toHaveBeenCalledWith(code);
      expect(onReviewed).not.toHaveBeenCalled();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  });

  describe('when reject returns a stale code', () => {
    it('reports stale without success', async () => {
      const user = userEvent.setup();

      reject.mockResolvedValue({ ok: false, status: 409, code: 'proof_media_changed' });
      renderActions();
      await user.type(screen.getByLabelText('Reason for rejection'), 'Blurry');
      await user.click(screen.getByRole('button', { name: 'Reject' }));

      expect(onStale).toHaveBeenCalledWith('proof_media_changed');
      expect(onReviewed).not.toHaveBeenCalled();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    });
  });

  describe('when approve returns a generic error', () => {
    it('shows the message and keeps the selection', async () => {
      const user = userEvent.setup();

      approve.mockResolvedValue({ ok: false, status: 400, code: 'validation_failed' });
      renderActions();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      await user.click(screen.getByRole('button', { name: 'Approve?' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Check the details and try again.');
      expect(onStale).not.toHaveBeenCalled();
      expect(onReviewed).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument();
    });
  });

  describe('when the request throws', () => {
    it('shows the request failed message', async () => {
      const user = userEvent.setup();

      approve.mockRejectedValue(new TypeError('network'));
      renderActions();
      await user.click(screen.getByRole('button', { name: 'Approve' }));
      await user.click(screen.getByRole('button', { name: 'Approve?' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
      expect(onStale).not.toHaveBeenCalled();
      expect(onReviewed).not.toHaveBeenCalled();
    });
  });
});
