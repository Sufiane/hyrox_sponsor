import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import PrivacyPage from './+page.svelte';

const mocks = vi.hoisted(() => ({
  goto: vi.fn(),
  exportData: vi.fn(),
  runExport: vi.fn(),
  session: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading' },
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('../../../lib/auth/session.svelte.ts', () => ({ session: mocks.session }));
vi.mock('../../../lib/privacy/authed-privacy-api.ts', () => ({
  authedPrivacyApi: (): object => ({ exportData: mocks.exportData }),
}));
vi.mock('../../../lib/privacy/run-export.ts', () => ({ runExport: mocks.runExport }));

describe('athlete privacy page', () => {
  beforeEach(() => {
    mocks.goto.mockReset();
    mocks.exportData.mockReset();
    mocks.runExport.mockReset();
    mocks.session.status = 'authenticated';
  });

  describe('when unauthenticated', () => {
    it('redirects to login', async () => {
      mocks.session.status = 'anonymous';
      render(PrivacyPage);

      await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith(expect.stringContaining('/login')));
      expect(screen.queryByRole('button', { name: 'Download my data' })).toBeNull();
    });
  });

  describe('when the button is clicked', () => {
    it('exports once, shows busy, then success', async () => {
      let finish: (value: unknown) => void = () => undefined;

      mocks.runExport.mockReturnValue(new Promise((resolve) => (finish = resolve)));
      render(PrivacyPage);

      await userEvent.click(screen.getByRole('button', { name: 'Download my data' }));

      expect(screen.getByRole('button', { name: 'Preparing...' })).toBeDisabled();
      expect(mocks.runExport).toHaveBeenCalledTimes(1);

      finish({ ok: true, value: undefined });

      expect(await screen.findByText('Your export was downloaded.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Download my data' })).toBeEnabled();
    });

    it('requests the athlete export with a fallback filename', async () => {
      mocks.runExport.mockImplementation((request: () => Promise<Response>) => {
        void request();

        return Promise.resolve({ ok: true, value: undefined });
      });
      render(PrivacyPage);

      await userEvent.click(screen.getByRole('button', { name: 'Download my data' }));

      expect(mocks.exportData).toHaveBeenCalledTimes(1);
      expect(mocks.runExport).toHaveBeenCalledWith(expect.any(Function), 'hyrox-sponsor-athlete-export.json');
    });
  });

  describe('when the request is rate limited', () => {
    it('tells the user to try again in a minute', async () => {
      mocks.runExport.mockResolvedValue({ ok: false, status: 429, code: 'too_many_requests' });
      render(PrivacyPage);

      await userEvent.click(screen.getByRole('button', { name: 'Download my data' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Try again in a minute.');
    });
  });

  describe('when the request fails', () => {
    it('shows an alert and allows retrying', async () => {
      mocks.runExport.mockResolvedValue({ ok: false, status: 500, code: 'boom' });
      render(PrivacyPage);

      await userEvent.click(screen.getByRole('button', { name: 'Download my data' }));

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Download my data' })).toBeEnabled();
    });
  });
});
