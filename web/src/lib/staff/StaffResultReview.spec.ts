import { render, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import StaffResultReview from './StaffResultReview.svelte';
import type { StaffResultApi } from './staff-result-api.ts';
import type { StaffResultDetail, StaffResultItem } from './staff-result-types.ts';

const ITEM: StaffResultItem = {
  raceResultId: 'r1',
  athleteId: 'athlete-1',
  athleteName: 'Adaeze Obi',
  raceName: 'Hyrox London',
  raceDate: '2026-12-01T09:00:00.000Z',
  division: 'SINGLE_OPEN_MEN',
  bibNumber: '1234',
  bibVerificationStatus: 'VERIFIED',
  finishTimeSeconds: 4_325,
  hasProofUrl: true,
  submittedAt: '2026-12-05T09:00:00.000Z',
};

function detail(overrides: Partial<StaffResultDetail> = {}): StaffResultDetail {
  return {
    raceResultId: 'r1',
    athleteId: 'athlete-1',
    athleteName: 'Adaeze Obi',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    division: 'SINGLE_OPEN_MEN',
    bibNumber: '1234',
    bibVerificationStatus: 'VERIFIED',
    finishTimeSeconds: 4_325,
    proofUrl: 'https://results.example.com/adaeze',
    photoUrl: 'https://cdn.test/r1.jpg',
    photoUrlExpiresAt: new Date(Date.now() + 600_000).toISOString(),
    submittedAt: '2026-12-05T09:00:00.000Z',
    ...overrides,
  };
}

describe('StaffResultReview', () => {
  let api: { [Key in keyof StaffResultApi]: Mock<StaffResultApi[Key]> };
  let onReviewed: Mock<(outcome: 'approved' | 'rejected') => void>;
  let onStale: Mock<(code: string) => void>;

  function renderReview(item: StaffResultItem = ITEM): void {
    render(StaffResultReview, { item, api, onReviewed, onStale });
  }

  beforeEach(() => {
    api = {
      listAwaitingReview: vi.fn<StaffResultApi['listAwaitingReview']>(),
      getDetail: vi.fn<StaffResultApi['getDetail']>().mockResolvedValue({ ok: true, value: detail() }),
      approve: vi.fn<StaffResultApi['approve']>().mockResolvedValue({ ok: true, value: undefined }),
      reject: vi.fn<StaffResultApi['reject']>().mockResolvedValue({ ok: true, value: undefined }),
    };
    onReviewed = vi.fn<(outcome: 'approved' | 'rejected') => void>();
    onStale = vi.fn<(code: string) => void>();
  });

  describe('summary', () => {
    it('labels the claimed time, division and bib', async () => {
      renderReview();

      const stats = screen.getByRole('group', { name: 'Result summary' });

      expect(within(stats).getByText('Claimed finish time')).toBeInTheDocument();
      expect(within(stats).getByText('1:12:05')).toBeInTheDocument();
      expect(within(stats).getByText('Division')).toBeInTheDocument();
      expect(within(stats).getByText('Bib number')).toBeInTheDocument();
      expect(await screen.findByRole('img', { name: 'Finish photo for Adaeze Obi' })).toHaveAttribute(
        'src',
        'https://cdn.test/r1.jpg',
      );
    });
  });

  describe('when the bib is verified', () => {
    it('shows a verified badge and no warning', async () => {
      renderReview();
      await screen.findByRole('img');

      expect(screen.getByText('Bib verified')).toBeInTheDocument();
      expect(screen.queryByText('Bib not verified yet')).not.toBeInTheDocument();
    });
  });

  describe('when the bib is not verified', () => {
    it('warns that the bib is not verified yet', async () => {
      renderReview({ ...ITEM, bibVerificationStatus: 'PENDING' });
      await screen.findByRole('img');

      expect(screen.getByText('Bib not verified yet')).toBeInTheDocument();
    });
  });

  describe('when the detail carries a proof link', () => {
    it('opens it safely in a new tab', async () => {
      renderReview();

      const link = await screen.findByRole('link', { name: 'Open proof link' });

      expect(link).toHaveAttribute('href', 'https://results.example.com/adaeze');
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });
  });

  describe.each(['javascript:alert(1)', 'http://results.example.com/adaeze'])(
    'when the proof link is %s',
    (proofUrl) => {
      it('does not render a link', async () => {
        api.getDetail.mockResolvedValue({ ok: true, value: detail({ proofUrl }) });
        renderReview();
        await screen.findByRole('img');

        expect(screen.queryByRole('link', { name: 'Open proof link' })).not.toBeInTheDocument();
      });
    },
  );

  describe('when there is no proof link', () => {
    it('says so', async () => {
      api.getDetail.mockResolvedValue({ ok: true, value: detail({ proofUrl: null }) });
      renderReview();

      expect(await screen.findByText('No proof link provided.')).toBeInTheDocument();
    });
  });

  describe('when approved', () => {
    it('sends the submittedAt stamp of the reviewed row', async () => {
      renderReview();
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(api.approve).toHaveBeenCalledWith('r1', '2026-12-05T09:00:00.000Z');
      expect(onReviewed).toHaveBeenCalledWith('approved');
    });
  });

  describe('when rejected', () => {
    it('sends the stamp and the reason', async () => {
      renderReview();
      await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
      await userEvent.type(screen.getByLabelText('Reason for rejection'), 'Time does not match photo');
      await userEvent.click(screen.getByRole('button', { name: 'Reject result' }));

      expect(api.reject).toHaveBeenCalledWith('r1', '2026-12-05T09:00:00.000Z', 'Time does not match photo');
      expect(onReviewed).toHaveBeenCalledWith('rejected');
    });
  });

  describe('when the result changed under the reviewer', () => {
    it('calls onStale with the code', async () => {
      api.approve.mockResolvedValue({ ok: false, status: 409, code: 'result_changed' });
      renderReview();
      await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
      await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));

      expect(onStale).toHaveBeenCalledWith('result_changed');
    });
  });
});
