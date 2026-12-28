import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import StaffResultsPage from './+page.svelte';

const { api, goto, staffSession, pageState } = vi.hoisted(() => ({
  api: {
    listAwaitingReview: vi.fn(),
    getDetail: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
  },
  goto: vi.fn(),
  staffSession: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading', staff: null },
  pageState: { url: new URL('http://localhost/staff/results') },
}));

vi.mock('$app/navigation', () => ({ goto }));
vi.mock('$app/state', () => ({ page: pageState }));
vi.mock('../../../lib/staff/staff-session.svelte.ts', () => ({ staffSession }));
vi.mock('../../../lib/staff/authed-staff-result-api.ts', () => ({ authedStaffResultApi: (): object => api }));

function entry(id: string, name: string): object {
  return {
    raceResultId: id,
    athleteId: `athlete-${id}`,
    athleteName: name,
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    division: 'SINGLE_OPEN_MEN',
    bibNumber: '1234',
    bibVerificationStatus: 'VERIFIED',
    finishTimeSeconds: 4_325,
    hasProofUrl: true,
    submittedAt: '2026-12-05T09:00:00.000Z',
  };
}

const TWO = { items: [entry('r1', 'Adaeze Obi'), entry('r2', 'Jonas Weber')], pendingTotal: 2 };

async function settle(): Promise<void> {
  for (let round = 0; round < 10; round++) {
    await tick();
    await Promise.resolve();
  }
}

describe('staff results page', () => {
  beforeEach(() => {
    Object.values(api).forEach((mock) => mock.mockReset());
    goto.mockReset();
    api.listAwaitingReview.mockResolvedValue({ ok: true, value: TWO });
    api.getDetail.mockResolvedValue({
      ok: true,
      value: {
        proofUrl: null,
        photoUrl: 'https://cdn.test/photo.jpg',
        photoUrlExpiresAt: new Date(Date.now() + 600_000).toISOString(),
      },
    });
    api.approve.mockResolvedValue({ ok: true, value: undefined });
    staffSession.status = 'authenticated';
    pageState.url = new URL('http://localhost/staff/results');
  });

  describe('when the staff session is authenticated', () => {
    it('loads the queue exactly once and lists the entries', async () => {
      render(StaffResultsPage);

      expect(await screen.findByRole('button', { name: /Adaeze Obi/ })).toBeInTheDocument();
      await settle();

      expect(api.listAwaitingReview).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Showing 2 of 2 awaiting review')).toBeInTheDocument();
    });
  });

  describe('when the staff session is anonymous', () => {
    it('does not load the queue', async () => {
      staffSession.status = 'anonymous';

      render(StaffResultsPage);
      await settle();

      expect(api.listAwaitingReview).not.toHaveBeenCalled();
    });
  });

  describe('when the queue is empty', () => {
    it('shows the empty state', async () => {
      api.listAwaitingReview.mockResolvedValue({ ok: true, value: { items: [], pendingTotal: 0 } });

      render(StaffResultsPage);

      expect(await screen.findByText('No race results awaiting review.')).toBeInTheDocument();
    });
  });

  describe('when an entry is selected', () => {
    beforeEach(async () => {
      render(StaffResultsPage);
      await userEvent.click(await screen.findByRole('button', { name: /Jonas Weber/ }));
    });

    it('opens the viewer for it and records the selection in the url', async () => {
      expect(await screen.findByRole('img', { name: 'Finish photo for Jonas Weber' })).toBeInTheDocument();
      expect(api.getDetail).toHaveBeenCalledWith('r2');
      expect(goto).toHaveBeenCalledWith('/staff/results?selected=r2', { replace: true, reset: false });
    });

    describe('and it is approved', () => {
      it('reloads the list and confirms', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));
        await settle();

        expect(api.approve).toHaveBeenCalledWith('r2', '2026-12-05T09:00:00.000Z');
        expect(api.listAwaitingReview).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('heading', { level: 2, name: 'Result review queue' })).toHaveFocus();
        expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Result approved.');
      });
    });

    describe('and the entry went stale', () => {
      it('shows the stale message and reloads', async () => {
        api.approve.mockResolvedValue({ ok: false, status: 409, code: 'result_not_pending' });
        await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));
        await settle();

        expect(screen.getByRole('status')).toHaveTextContent('This result was already reviewed by someone else.');
        expect(api.listAwaitingReview).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('when the url already carries a selection', () => {
    it('opens that entry', async () => {
      pageState.url = new URL('http://localhost/staff/results?selected=r1');

      render(StaffResultsPage);

      expect(await screen.findByRole('img', { name: 'Finish photo for Adaeze Obi' })).toBeInTheDocument();
    });
  });

  describe('when the load fails', () => {
    it('shows an error with a retry button and does not loop', async () => {
      api.listAwaitingReview.mockResolvedValue({ ok: false, status: 500, code: 'boom' });

      render(StaffResultsPage);

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      await settle();

      expect(api.listAwaitingReview).toHaveBeenCalledTimes(1);

      api.listAwaitingReview.mockResolvedValue({ ok: true, value: TWO });
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await screen.findByRole('button', { name: /Adaeze Obi/ })).toBeInTheDocument();
    });
  });
});
