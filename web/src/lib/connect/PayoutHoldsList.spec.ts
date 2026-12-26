import { render, screen, within } from '@testing-library/svelte';
import type { Mock } from 'vitest';
import PayoutHoldsList from './PayoutHoldsList.svelte';
import type { ApiResult } from '../results/api-result.ts';
import type { ConnectApi, ConnectStatus, PayoutHold, PayoutHoldsResponse } from './connect-api.ts';

const OPEN_HOLD: PayoutHold = {
  kind: 'AWAITING_OPEN',
  raceEntryId: 'entry-1',
  raceName: 'HYROX Marseille',
  raceDate: '2026-11-01T08:00:00.000Z',
  auctionCount: 2,
  since: '2026-11-02T08:00:00.000Z',
  deadlineAt: null,
};

const PAYOUT_HOLD: PayoutHold = {
  kind: 'AWAITING_PAYOUT',
  raceEntryId: 'entry-2',
  raceName: 'HYROX Lyon',
  raceDate: '2026-10-05T08:00:00.000Z',
  auctionCount: 1,
  since: '2026-10-06T08:00:00.000Z',
  deadlineAt: '2026-12-02T08:00:00.000Z',
};

function holdsResult(payoutStatus: ConnectStatus, holds: PayoutHold[]): ApiResult<PayoutHoldsResponse> {
  return { ok: true, value: { payoutStatus, holds } };
}

describe('PayoutHoldsList', () => {
  let fetchPayoutHolds: Mock<ConnectApi['fetchPayoutHolds']>;

  async function renderList(): Promise<void> {
    render(PayoutHoldsList, {
      props: { api: { fetchConnectStatus: vi.fn(), fetchPayoutHolds, requestOnboardingLink: vi.fn() } },
    });

    await vi.waitFor(() => expect(fetchPayoutHolds).toHaveBeenCalledTimes(1));
    await Promise.resolve();
  }

  beforeEach(() => {
    fetchPayoutHolds = vi.fn<ConnectApi['fetchPayoutHolds']>();
  });

  describe('when there are holds', () => {
    beforeEach(() => {
      fetchPayoutHolds.mockResolvedValue(holdsResult('INCOMPLETE', [OPEN_HOLD, PAYOUT_HOLD]));
    });

    it('lists one item per hold', async () => {
      await renderList();

      expect(await screen.findAllByRole('listitem')).toHaveLength(2);
    });

    it('shows the race name, date and auction copy for an awaiting-open hold', async () => {
      await renderList();

      const [item] = await screen.findAllByRole('listitem');

      expect(item).toHaveTextContent('HYROX Marseille');
      expect(item).toHaveTextContent('1 November 2026');
      expect(item).toHaveTextContent('2 auctions waiting to open until payouts are ready.');
    });

    it('shows the payout-held copy and close date for an awaiting-payout hold', async () => {
      await renderList();

      const item = (await screen.findAllByRole('listitem'))[1];

      expect(within(item).getByText(/1 auction sold/)).toBeInTheDocument();
      expect(item).toHaveTextContent('Scheduled to close 2 December 2026.');
    });

    it('omits the deadline when there is none', async () => {
      await renderList();

      const [item] = await screen.findAllByRole('listitem');

      expect(item).not.toHaveTextContent('by');
    });

    it('links to the payouts page with the status action label', async () => {
      await renderList();

      expect(await screen.findByRole('link', { name: 'Continue setup' })).toHaveAttribute('href', '/account/payouts');
    });
  });

  describe.each([
    ['NOT_STARTED', 'Set up payouts'],
    ['RESTRICTED', 'Fix payout details'],
  ] as const)('when payout status is %s', (status, label) => {
    it('labels the link accordingly', async () => {
      fetchPayoutHolds.mockResolvedValue(holdsResult(status, [OPEN_HOLD]));

      await renderList();

      expect(await screen.findByRole('link', { name: label })).toBeInTheDocument();
    });
  });

  describe('when payout status is READY', () => {
    it('shows holds without a link', async () => {
      fetchPayoutHolds.mockResolvedValue(holdsResult('READY', [PAYOUT_HOLD]));

      await renderList();

      expect(await screen.findByRole('listitem')).toBeInTheDocument();
      expect(screen.queryByRole('link')).toBeNull();
    });
  });

  describe('when there are no holds', () => {
    it('renders nothing', async () => {
      fetchPayoutHolds.mockResolvedValue(holdsResult('READY', []));

      await renderList();

      expect(screen.queryByRole('status')).toBeNull();
    });

    describe('when payouts are not ready', () => {
      it('shows the single payout gate banner', async () => {
        fetchPayoutHolds.mockResolvedValue(holdsResult('INCOMPLETE', []));

        await renderList();

        expect(await screen.findByRole('status')).toHaveTextContent('Finish payout setup');
        expect(screen.getByRole('link', { name: 'Continue setup' })).toHaveAttribute('href', '/account/payouts');
      });
    });
  });

  describe('when the request fails', () => {
    it('renders nothing for an error result', async () => {
      fetchPayoutHolds.mockResolvedValue({ ok: false, status: 500, code: 'internal_error' });

      await renderList();

      expect(screen.queryByRole('status')).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('renders nothing for a thrown error', async () => {
      fetchPayoutHolds.mockRejectedValue(new Error('network'));

      await renderList();

      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('while the request is pending', () => {
    it('renders nothing', async () => {
      fetchPayoutHolds.mockReturnValue(new Promise(() => {}));

      await renderList();

      expect(screen.queryByRole('status')).toBeNull();
    });
  });

  describe('onloaded', () => {
    async function renderWith(onloaded: Mock): Promise<void> {
      render(PayoutHoldsList, {
        props: { api: { fetchConnectStatus: vi.fn(), fetchPayoutHolds, requestOnboardingLink: vi.fn() }, onloaded },
      });

      await vi.waitFor(() => expect(onloaded).toHaveBeenCalledTimes(1));
    }

    describe('when the holds load', () => {
      it('reports them', async () => {
        const onloaded = vi.fn();
        fetchPayoutHolds.mockResolvedValue(holdsResult('INCOMPLETE', [OPEN_HOLD]));

        await renderWith(onloaded);

        expect(onloaded).toHaveBeenCalledWith({ payoutStatus: 'INCOMPLETE', holds: [OPEN_HOLD] });
      });
    });

    describe('when the api answers with an error', () => {
      it('reports null', async () => {
        const onloaded = vi.fn();
        fetchPayoutHolds.mockResolvedValue({ ok: false, status: 500, code: 'boom' });

        await renderWith(onloaded);

        expect(onloaded).toHaveBeenCalledWith(null);
      });
    });

    describe('when the request rejects', () => {
      it('reports null', async () => {
        const onloaded = vi.fn();
        fetchPayoutHolds.mockRejectedValue(new Error('network'));

        await renderWith(onloaded);

        expect(onloaded).toHaveBeenCalledWith(null);
      });
    });
  });
});
