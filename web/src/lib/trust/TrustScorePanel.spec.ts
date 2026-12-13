import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import TrustScorePanel from './TrustScorePanel.svelte';
import type { TrustApi, TrustResponse } from './trust-api.ts';
import type { ApiResult } from '../results/api-result.ts';

const TRUST: TrustResponse = {
  score: 65,
  band: 'good',
  banned: false,
  baseScore: 50,
  factors: [
    { code: 'verified_entries', count: 3, points: 15 },
    { code: 'active_strikes', count: 1, points: -20 },
  ],
};

describe('TrustScorePanel', () => {
  let fetchTrust: Mock<TrustApi['fetchTrust']>;

  function renderPanel(): void {
    render(TrustScorePanel, { api: { fetchTrust } });
  }

  beforeEach(() => {
    fetchTrust = vi.fn<TrustApi['fetchTrust']>();
  });

  describe('when loading', () => {
    it('shows a status message', () => {
      fetchTrust.mockReturnValue(new Promise<ApiResult<TrustResponse>>(() => undefined));

      renderPanel();

      expect(screen.getByRole('status')).toHaveTextContent('Loading');
    });
  });

  describe('when the API fails', () => {
    beforeEach(() => {
      fetchTrust.mockResolvedValueOnce({ ok: false, status: 502, code: 'request_failed' });
    });

    it('shows an error', async () => {
      renderPanel();

      expect(await screen.findByRole('alert')).toHaveTextContent('could not load');
    });

    it('refetches on retry', async () => {
      fetchTrust.mockResolvedValueOnce({ ok: true, value: TRUST });
      renderPanel();

      await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

      await waitFor(() => expect(screen.getByRole('meter')).toBeInTheDocument());
      expect(fetchTrust).toHaveBeenCalledTimes(2);
    });
  });

  describe('when ready', () => {
    beforeEach(() => {
      fetchTrust.mockResolvedValue({ ok: true, value: TRUST });
    });

    it('shows the badge', async () => {
      renderPanel();

      expect(await screen.findByRole('meter')).toHaveAttribute('aria-valuenow', '65');
    });

    it('shows one row per factor with signed points', async () => {
      renderPanel();

      await screen.findByRole('meter');

      expect(screen.getAllByRole('listitem')).toHaveLength(2);
      expect(screen.getByText('+15')).toBeInTheDocument();
      expect(screen.getByText('-20')).toBeInTheDocument();
    });
  });

  describe('when the account is banned', () => {
    beforeEach(() => {
      fetchTrust.mockResolvedValue({ ok: true, value: { ...TRUST, banned: true } });
    });

    it('shows the restricted message instead of the badge', async () => {
      renderPanel();

      expect(await screen.findByText(/restricted/)).toHaveAttribute('role', 'status');
      expect(screen.queryByRole('meter')).not.toBeInTheDocument();
    });
  });
});
