import { render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import StaffProofsPage from './+page.svelte';

const { listAwaitingReview, staffSession } = vi.hoisted(() => ({
  listAwaitingReview: vi.fn(),
  staffSession: { status: 'authenticated' as 'authenticated' | 'anonymous' | 'loading', staff: null },
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('../../../lib/staff/staff-session.svelte.ts', () => ({ staffSession }));

vi.mock('../../../lib/staff/authed-staff-proof-api.ts', () => ({
  authedStaffProofApi: (): object => ({ listAwaitingReview }),
}));

async function settle(): Promise<void> {
  for (let round = 0; round < 10; round++) {
    await tick();
    await Promise.resolve();
  }
}

describe('staff proofs page', () => {
  beforeEach(() => {
    listAwaitingReview.mockReset();
    listAwaitingReview.mockResolvedValue({ ok: true, value: { items: [], pendingTotal: 0 } });
    staffSession.status = 'authenticated';
  });

  describe('when the staff session is authenticated', () => {
    it('loads the queue exactly once', async () => {
      render(StaffProofsPage);

      await screen.findByText(/Sponsorship proofs awaiting review/);
      await settle();

      expect(listAwaitingReview).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the staff session is anonymous', () => {
    it('does not load the queue', async () => {
      staffSession.status = 'anonymous';

      render(StaffProofsPage);
      await settle();

      expect(listAwaitingReview).not.toHaveBeenCalled();
    });
  });

  describe('when the load fails', () => {
    it('shows an error with a retry button and does not loop', async () => {
      listAwaitingReview.mockResolvedValue({ ok: false, status: 500, code: 'boom' });

      render(StaffProofsPage);

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      await settle();

      expect(listAwaitingReview).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    });
  });
});
