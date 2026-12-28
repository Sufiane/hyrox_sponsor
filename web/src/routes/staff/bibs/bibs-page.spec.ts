import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { tick } from 'svelte';
import StaffBibsPage from './+page.svelte';

const { api, goto, staffSession, pageState } = vi.hoisted(() => ({
  api: {
    listAwaitingReview: vi.fn(),
    getDocumentUrl: vi.fn(),
    approve: vi.fn(),
    reject: vi.fn(),
  },
  goto: vi.fn(),
  staffSession: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading', staff: null },
  pageState: { url: new URL('http://localhost/staff/bibs') },
}));

vi.mock('$app/navigation', () => ({ goto }));
vi.mock('$app/state', () => ({ page: pageState }));
vi.mock('../../../lib/staff/staff-session.svelte.ts', () => ({ staffSession }));
vi.mock('../../../lib/staff/authed-staff-bib-api.ts', () => ({ authedStaffBibApi: (): object => api }));

function entry(id: string, name: string): object {
  return {
    raceEntryId: id,
    athleteId: `athlete-${id}`,
    athleteName: name,
    raceId: 'race-1',
    raceName: 'Hyrox London',
    raceDate: '2026-12-01T09:00:00.000Z',
    division: 'SINGLE_OPEN_MEN',
    bibNumber: '1234',
    documentKey: `bib-docs/${id}.jpg`,
    submittedAt: '2026-12-05T09:00:00.000Z',
  };
}

const TWO = { items: [entry('e1', 'Adaeze Obi'), entry('e2', 'Jonas Weber')], pendingTotal: 2 };

async function settle(): Promise<void> {
  for (let round = 0; round < 10; round++) {
    await tick();
    await Promise.resolve();
  }
}

describe('staff bibs page', () => {
  beforeEach(() => {
    Object.values(api).forEach((mock) => mock.mockReset());
    goto.mockReset();
    api.listAwaitingReview.mockResolvedValue({ ok: true, value: TWO });
    api.getDocumentUrl.mockResolvedValue({
      ok: true,
      value: {
        url: 'https://cdn.test/doc.jpg',
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        documentKey: 'k',
      },
    });
    api.approve.mockResolvedValue({ ok: true, value: undefined });
    staffSession.status = 'authenticated';
    pageState.url = new URL('http://localhost/staff/bibs');
  });

  describe('when the staff session is authenticated', () => {
    it('loads the queue exactly once and lists the entries', async () => {
      render(StaffBibsPage);

      expect(await screen.findByRole('button', { name: /Adaeze Obi/ })).toBeInTheDocument();
      await settle();

      expect(api.listAwaitingReview).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Showing 2 of 2 awaiting review')).toBeInTheDocument();
    });
  });

  describe('when the staff session is anonymous', () => {
    it('does not load the queue', async () => {
      staffSession.status = 'anonymous';

      render(StaffBibsPage);
      await settle();

      expect(api.listAwaitingReview).not.toHaveBeenCalled();
    });
  });

  describe('when the queue is empty', () => {
    it('shows the empty state', async () => {
      api.listAwaitingReview.mockResolvedValue({ ok: true, value: { items: [], pendingTotal: 0 } });

      render(StaffBibsPage);

      expect(await screen.findByText('No bib numbers awaiting review.')).toBeInTheDocument();
    });
  });

  describe('when an entry is selected', () => {
    beforeEach(async () => {
      render(StaffBibsPage);
      await userEvent.click(await screen.findByRole('button', { name: /Jonas Weber/ }));
    });

    it('opens the viewer for it and records the selection in the url', async () => {
      expect(await screen.findByRole('img', { name: 'Bib document for Jonas Weber' })).toBeInTheDocument();
      expect(api.getDocumentUrl).toHaveBeenCalledWith('e2');
      expect(goto).toHaveBeenCalledWith('/staff/bibs?selected=e2', { replace: true, reset: false });
    });

    describe('and it is approved', () => {
      it('reloads the list and confirms', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));
        await settle();

        expect(api.approve).toHaveBeenCalledWith('e2', 'bib-docs/e2.jpg');
        expect(api.listAwaitingReview).toHaveBeenCalledTimes(2);
        expect(screen.getByRole('heading', { level: 2, name: 'Bib review queue' })).toHaveFocus();
        expect(screen.getByRole('status', { name: '' })).toHaveTextContent('Bib approved.');
      });
    });

    describe('and the entry went stale', () => {
      it('shows the stale message and reloads', async () => {
        api.approve.mockResolvedValue({ ok: false, status: 409, code: 'verification_not_pending' });
        await userEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await userEvent.click(screen.getByRole('button', { name: 'Confirm approve' }));
        await settle();

        expect(screen.getByRole('status')).toHaveTextContent('This bib was already reviewed by someone else.');
        expect(api.listAwaitingReview).toHaveBeenCalledTimes(2);
      });
    });
  });

  describe('when the url already carries a selection', () => {
    it('opens that entry', async () => {
      pageState.url = new URL('http://localhost/staff/bibs?selected=e1');

      render(StaffBibsPage);

      expect(await screen.findByRole('img', { name: 'Bib document for Adaeze Obi' })).toBeInTheDocument();
    });
  });

  describe('when the load fails', () => {
    it('shows an error with a retry button and does not loop', async () => {
      api.listAwaitingReview.mockResolvedValue({ ok: false, status: 500, code: 'boom' });

      render(StaffBibsPage);

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      await settle();

      expect(api.listAwaitingReview).toHaveBeenCalledTimes(1);

      api.listAwaitingReview.mockResolvedValue({ ok: true, value: TWO });
      await userEvent.click(screen.getByRole('button', { name: 'Retry' }));

      expect(await screen.findByRole('button', { name: /Adaeze Obi/ })).toBeInTheDocument();
    });
  });
});
