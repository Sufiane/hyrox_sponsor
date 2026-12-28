import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import StaffBibReview from './StaffBibReview.svelte';
import type { StaffBibApi } from './staff-bib-api.ts';
import type { StaffBibItem } from './staff-bib-types.ts';

const ITEM: StaffBibItem = {
  raceEntryId: 'e1',
  athleteId: 'athlete-1',
  athleteName: 'Adaeze Obi',
  raceId: 'race-1',
  raceName: 'Hyrox London',
  raceDate: '2026-12-01T09:00:00.000Z',
  division: 'SINGLE_OPEN_MEN',
  bibNumber: '1234',
  documentKey: 'bib-docs/e1.jpg',
  submittedAt: '2026-12-05T09:00:00.000Z',
};

describe('StaffBibReview', () => {
  let api: { [Key in keyof StaffBibApi]: Mock<StaffBibApi[Key]> };
  let onReviewed: Mock<(outcome: 'approved' | 'rejected') => void>;
  let onStale: Mock<(code: string) => void>;

  beforeEach(() => {
    api = {
      listAwaitingReview: vi.fn<StaffBibApi['listAwaitingReview']>(),
      getDocumentUrl: vi.fn<StaffBibApi['getDocumentUrl']>().mockResolvedValue({
        ok: true,
        value: {
          url: 'https://cdn.test/e1.jpg',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          documentKey: 'bib-docs/e1.jpg',
        },
      }),
      approve: vi.fn<StaffBibApi['approve']>().mockResolvedValue({ ok: true, value: undefined }),
      reject: vi.fn<StaffBibApi['reject']>().mockResolvedValue({ ok: true, value: undefined }),
    };
    onReviewed = vi.fn<(outcome: 'approved' | 'rejected') => void>();
    onStale = vi.fn<(code: string) => void>();
    render(StaffBibReview, { item: ITEM, api, onReviewed, onStale });
  });

  describe('summary', () => {
    it('names the athlete and race and labels each stat', () => {
      expect(screen.getByRole('heading', { name: 'Adaeze Obi' })).toBeInTheDocument();
      expect(screen.getByText(/Hyrox London/)).toBeInTheDocument();

      const stats = screen.getByRole('group', { name: 'Bib summary' });

      expect(within(stats).getByText('Bib number')).toBeInTheDocument();
      expect(within(stats).getByText('1234')).toBeInTheDocument();
      expect(within(stats).getByText('Division')).toBeInTheDocument();
      expect(within(stats).getByText('Submitted')).toBeInTheDocument();
    });

    it('shows the bib document for this entry', async () => {
      expect(await screen.findByRole('img', { name: 'Bib document for Adaeze Obi' })).toHaveAttribute(
        'src',
        'https://cdn.test/e1.jpg',
      );
      expect(api.getDocumentUrl).toHaveBeenCalledWith('e1');
    });
  });

  describe('when approved', () => {
    it('sends the reviewed document key', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(api.approve).toHaveBeenCalledWith('e1', 'bib-docs/e1.jpg');
      expect(onReviewed).toHaveBeenCalledWith('approved');
    });
  });

  describe('when rejected', () => {
    it('sends the reviewed document key and the reason', async () => {
      await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
      await userEvent.type(screen.getByLabelText('Reason for rejection'), 'Number unreadable');
      await userEvent.click(screen.getByRole('button', { name: 'Reject bib' }));

      expect(api.reject).toHaveBeenCalledWith('e1', 'bib-docs/e1.jpg', 'Number unreadable');
      expect(onReviewed).toHaveBeenCalledWith('rejected');
    });
  });

  describe('when the document changed under the reviewer', () => {
    it('calls onStale with the code', async () => {
      api.approve.mockResolvedValue({ ok: false, status: 409, code: 'verification_document_changed' });
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(onStale).toHaveBeenCalledWith('verification_document_changed');
    });
  });
});
