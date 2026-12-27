import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import EntryDetailPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  goto: vi.fn(),
  listOwnEntries: vi.fn(),
  getVerification: vi.fn(),
  uploadDocument: vi.fn(),
  cancel: vi.fn(),
  session: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading' },
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/state', () => ({ page: { params: { raceEntryId: 'entry-1' } } }));
vi.mock('../../../../lib/auth/session.svelte.ts', () => ({ session: mocks.session }));
vi.mock('../../../../lib/results/authed-results-api.ts', () => ({
  authedResultSubmitApi: (): object => ({ listOwnEntries: mocks.listOwnEntries }),
}));
vi.mock('../../../../lib/entries/authed-entry-api.ts', () => ({
  API_BASE_URL: 'http://api',
  authedVerificationApi: (): object => ({ getVerification: mocks.getVerification }),
}));
vi.mock('../../../../lib/entries/upload-document.ts', () => ({ uploadDocument: mocks.uploadDocument }));

const ENTRY = {
  raceEntryId: 'entry-1',
  raceName: 'Hyrox Berlin',
  raceDate: '2027-03-14T08:00:00.000Z',
  timezone: 'Europe/Berlin',
  division: 'SINGLE_OPEN_MEN',
  bibVerificationStatus: 'PENDING',
  resultStatus: null,
};

const NEEDS_DOCUMENT = {
  verificationStatus: 'PENDING',
  bibNumber: null,
  hasDocument: false,
  rejectionReason: null,
  submittedAt: null,
  reviewedAt: null,
};

function uploadResolves(value: object): void {
  mocks.uploadDocument.mockReturnValue({ result: Promise.resolve(value), cancel: mocks.cancel });
}

function respondWith(verification: object): void {
  mocks.getVerification.mockResolvedValue({ ok: true, value: verification });
}

describe('entry detail page', () => {
  beforeEach(() => {
    mocks.goto.mockReset();
    mocks.uploadDocument.mockReset();
    mocks.cancel.mockReset();
    mocks.session.status = 'authenticated';
    mocks.listOwnEntries.mockResolvedValue({ ok: true, value: { items: [ENTRY] } });
    respondWith(NEEDS_DOCUMENT);
    URL.createObjectURL = vi.fn().mockReturnValue('blob:x');
    URL.revokeObjectURL = vi.fn();
  });

  describe('when unauthenticated', () => {
    it('redirects to login without loading', async () => {
      mocks.session.status = 'anonymous';
      mocks.getVerification.mockClear();

      render(EntryDetailPage);

      await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith(expect.stringContaining('/login')));
      expect(mocks.getVerification).not.toHaveBeenCalled();
    });
  });

  describe('when loading', () => {
    it('announces loading', () => {
      mocks.listOwnEntries.mockReturnValue(new Promise(() => {}));

      render(EntryDetailPage);

      expect(screen.getByRole('status')).toHaveTextContent('Loading your entry...');
    });
  });

  describe('when the entry needs a document', () => {
    it('shows the header, unverified badge, stepper and upload form', async () => {
      render(EntryDetailPage);

      expect(await screen.findByRole('heading', { name: 'Hyrox Berlin' })).toBeInTheDocument();
      expect(screen.getByText('Unverified')).toBeInTheDocument();
      expect(screen.getByRole('list', { name: 'Entry progress' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Upload your bib document' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Set your floor prices' })).toHaveAttribute(
        'href',
        '/account/floor-prices?entry=entry-1',
      );
    });

    it('uploads, reloads the status and moves focus to the status card', async () => {
      const user = userEvent.setup({ applyAccept: false });

      uploadResolves({
        ok: true,
        value: { raceEntryId: 'entry-1', verificationStatus: 'PENDING', submittedAt: '2026-12-27T10:00:00.000Z' },
      });
      render(EntryDetailPage);
      await user.type(await screen.findByLabelText('Bib number'), 'B-7');
      await user.upload(screen.getByLabelText('Photo or PDF'), new File(['abc'], 'bib.png', { type: 'image/png' }));
      respondWith({ ...NEEDS_DOCUMENT, hasDocument: true, bibNumber: 'B-7', submittedAt: '2026-12-27T10:00:00.000Z' });
      await user.click(screen.getByRole('button', { name: 'Send document' }));

      expect(await screen.findByText('Submitted, awaiting review')).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole('heading', { name: 'Bib check' })).toHaveFocus());
      expect(mocks.uploadDocument).toHaveBeenCalledWith(
        expect.objectContaining({
          url: 'http://api/race-entries/entry-1/verification-document',
          bibNumber: 'B-7',
        }),
      );
    });
  });

  describe('when review is pending', () => {
    it('hides the form behind a replace option', async () => {
      respondWith({ ...NEEDS_DOCUMENT, hasDocument: true, bibNumber: 'B-7' });

      render(EntryDetailPage);

      expect(await screen.findByText('Submitted, awaiting review')).toBeInTheDocument();
      expect(screen.getByText('Upload a different document')).toBeInTheDocument();
    });
  });

  describe('when rejected', () => {
    it('shows the reason and a new upload form', async () => {
      respondWith({
        ...NEEDS_DOCUMENT,
        verificationStatus: 'REJECTED',
        hasDocument: true,
        rejectionReason: 'Bib not readable',
      });

      render(EntryDetailPage);

      expect(await screen.findByText(/Bib not readable/)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Upload a new document' })).toBeInTheDocument();
    });
  });

  describe('when verified', () => {
    beforeEach(() => {
      respondWith({ ...NEEDS_DOCUMENT, verificationStatus: 'VERIFIED', hasDocument: true, bibNumber: 'B-7' });
    });

    it('hides the upload form and shows the verified badge', async () => {
      render(EntryDetailPage);

      expect(await screen.findByText('Your entry is verified.', { exact: false })).toBeInTheDocument();
      expect(screen.getAllByText('Verified').length).toBeGreaterThan(0);
      expect(screen.queryByLabelText('Bib number')).toBeNull();
    });

    it('links to the result form', async () => {
      render(EntryDetailPage);

      expect(await screen.findByRole('link', { name: 'Add your race result' })).toHaveAttribute(
        'href',
        '/results/submit/entry-1',
      );
    });
  });

  describe('when the race has already started', () => {
    it('hides the form and explains why after the upload fails', async () => {
      const user = userEvent.setup({ applyAccept: false });

      uploadResolves({ ok: false, status: 409, code: 'race_already_started' });
      render(EntryDetailPage);
      await user.type(await screen.findByLabelText('Bib number'), 'B-7');
      await user.upload(screen.getByLabelText('Photo or PDF'), new File(['abc'], 'bib.png', { type: 'image/png' }));
      await user.click(screen.getByRole('button', { name: 'Send document' }));

      expect(await screen.findByText(/race has already started/)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByLabelText('Bib number')).toBeNull());
    });
  });

  describe('when the entry is not in the list', () => {
    it('shows a not found state', async () => {
      mocks.listOwnEntries.mockResolvedValue({ ok: true, value: { items: [] } });

      render(EntryDetailPage);

      expect(await screen.findByRole('heading', { name: 'We could not find that race entry' })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Back to my entries' })).toHaveAttribute('href', '/account/entries');
    });
  });

  describe('when the verification returns 404', () => {
    it('shows a not found state', async () => {
      mocks.getVerification.mockResolvedValue({ ok: false, status: 404, code: 'race_entry_not_found' });

      render(EntryDetailPage);

      expect(await screen.findByRole('heading', { name: 'We could not find that race entry' })).toBeInTheDocument();
    });
  });

  describe('when loading fails', () => {
    it('shows an alert and retries', async () => {
      mocks.getVerification.mockResolvedValueOnce({ ok: false, status: 500, code: 'boom' });

      render(EntryDetailPage);

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Something went wrong on our side. Try again in a moment.',
      );

      await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

      expect(await screen.findByRole('heading', { name: 'Hyrox Berlin' })).toBeInTheDocument();
    });
  });

  describe('when refreshing the status after an upload fails', () => {
    it('says so instead of claiming a status', async () => {
      const user = userEvent.setup({ applyAccept: false });

      uploadResolves({ ok: true, value: { raceEntryId: 'entry-1', verificationStatus: 'PENDING', submittedAt: 'x' } });
      render(EntryDetailPage);
      await user.type(await screen.findByLabelText('Bib number'), 'B-7');
      await user.upload(screen.getByLabelText('Photo or PDF'), new File(['abc'], 'bib.png', { type: 'image/png' }));
      mocks.getVerification.mockResolvedValue({ ok: false, status: 500, code: 'boom' });
      await user.click(screen.getByRole('button', { name: 'Send document' }));

      expect(await screen.findByText(/could not refresh its status/)).toBeInTheDocument();
      expect(screen.queryByText('Submitted, awaiting review')).toBeNull();
    });
  });

  describe('when the page is left during an upload', () => {
    it('cancels the upload', async () => {
      const user = userEvent.setup({ applyAccept: false });

      mocks.uploadDocument.mockReturnValue({ result: new Promise(() => {}), cancel: mocks.cancel });

      const { unmount } = render(EntryDetailPage);

      await user.type(await screen.findByLabelText('Bib number'), 'B-7');
      await user.upload(screen.getByLabelText('Photo or PDF'), new File(['abc'], 'bib.png', { type: 'image/png' }));
      await user.click(screen.getByRole('button', { name: 'Send document' }));
      unmount();

      expect(mocks.cancel).toHaveBeenCalled();
    });
  });
});
