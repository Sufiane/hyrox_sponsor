import { render, screen } from '@testing-library/svelte';
import ProofsPage from './+page.svelte';

const { fetchConnectStatus } = vi.hoisted(() => ({ fetchConnectStatus: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));

vi.mock('../../../lib/auth/session.svelte.ts', () => ({
  session: { status: 'authenticated', athlete: { id: 'a1', name: 'Sam Kim', emailVerified: true } },
}));

vi.mock('../../../lib/proofs/authed-proof-api.ts', () => ({
  authedProofApi: (): object => ({ listOwn: (): Promise<never> => new Promise(() => {}) }),
}));

vi.mock('../../../lib/connect/authed-connect-api.ts', () => ({
  authedConnectApi: (): object => ({ fetchConnectStatus, requestOnboardingLink: vi.fn() }),
}));

describe('proofs page payout gate', () => {
  describe('when payouts are not ready', () => {
    it('shows the banner with the proofs sentence', async () => {
      fetchConnectStatus.mockResolvedValue({ ok: true, value: { status: 'RESTRICTED', requirementsDue: null } });

      render(ProofsPage);

      expect(await screen.findByText(/You cannot be paid for an approved proof/)).toBeInTheDocument();
    });
  });
});
