import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import StaffBlockedPayoutList from './StaffBlockedPayoutList.svelte';
import type { StaffBlockedPayoutApi } from './staff-blocked-payout-api.ts';
import type { StaffBlockedPayoutItem } from './staff-blocked-payout-types.ts';

function item(overrides: Partial<StaffBlockedPayoutItem> = {}): StaffBlockedPayoutItem {
  return {
    raceEntryId: 'e1',
    raceName: 'Hyrox London',
    athlete: { id: 'athlete-1', name: 'Adaeze Obi', email: 'adaeze@example.com' },
    connectStatus: 'NOT_STARTED',
    emailVerified: true,
    isBanned: false,
    waitingCount: 2,
    oldestApprovedAt: '2026-11-01T09:00:00.000Z',
    daysWaiting: 41,
    remindersSent: 1,
    remindersExhausted: false,
    lastStaffNudgeAt: null,
    lastStaffNudgeBy: null,
    canNudge: true,
    ...overrides,
  };
}

function fakeApi(nudge = vi.fn()): StaffBlockedPayoutApi {
  return { listBlocked: vi.fn(), nudge };
}

function renderList(
  items: StaffBlockedPayoutItem[],
  options: { total?: number; api?: StaffBlockedPayoutApi; onChanged?: () => void } = {},
): void {
  render(StaffBlockedPayoutList, {
    items,
    total: options.total ?? items.length,
    api: options.api ?? fakeApi(),
    onChanged: options.onChanged ?? vi.fn(),
  });
}

describe('StaffBlockedPayoutList', () => {
  describe('when there are no items', () => {
    it('shows the empty state', () => {
      renderList([]);

      expect(screen.getByText('No blocked payouts.')).toBeInTheDocument();
    });
  });

  describe('when items are present', () => {
    beforeEach(() => renderList([item()]));

    it('shows athlete, race and waiting details', () => {
      expect(screen.getByText('Adaeze Obi')).toBeInTheDocument();
      expect(screen.getByText('adaeze@example.com')).toBeInTheDocument();
      expect(screen.getByText('Hyrox London')).toBeInTheDocument();
    });

    it('labels each figure', () => {
      expect(screen.getByText('Waiting sponsorships')).toBeInTheDocument();
      expect(screen.getByText('2')).toBeInTheDocument();
      expect(screen.getByText('Days waiting')).toBeInTheDocument();
      expect(screen.getByText('41 days')).toBeInTheDocument();
      expect(screen.getByText('Reminders sent')).toBeInTheDocument();
      expect(screen.getByText('Payout status')).toBeInTheDocument();
    });

    it('omits Held (gross) when the amount is absent', () => {
      expect(screen.queryByText('Held (gross)')).not.toBeInTheDocument();
    });

    it('explains the connect status in plain language', () => {
      expect(screen.getByText('Has not started payout setup.')).toBeInTheDocument();
    });

    it('shows reminders sent out of three', () => {
      expect(screen.getByText('1/3 sent')).toBeInTheDocument();
    });

    it('shows no last nudge', () => {
      expect(screen.getByText('Never nudged')).toBeInTheDocument();
    });

    it('shows no capped header', () => {
      expect(screen.queryByText(/Showing /)).not.toBeInTheDocument();
    });

    it('enables the nudge button', () => {
      expect(screen.getByRole('button', { name: 'Nudge Adaeze Obi' })).toBeEnabled();
    });
  });

  describe('when one day has passed', () => {
    it('uses singular wording', () => {
      renderList([item({ waitingCount: 1, daysWaiting: 1 })]);

      expect(screen.getByText('1 day')).toBeInTheDocument();
    });
  });

  describe('when the held amount is present', () => {
    it('shows Held (gross) formatted in dollars', () => {
      renderList([item({ amountAtRiskCents: 15_000 })]);

      expect(screen.getByText('Held (gross)')).toBeInTheDocument();
      expect(screen.getByText('$150')).toBeInTheDocument();
    });
  });

  describe('when reminders are exhausted', () => {
    it('says so', () => {
      renderList([item({ remindersSent: 3, remindersExhausted: true })]);

      expect(screen.getByText('Exhausted (3/3)')).toBeInTheDocument();
    });
  });

  describe('when the athlete was nudged by staff', () => {
    it('shows the date', () => {
      renderList([item({ lastStaffNudgeAt: '2026-12-05T09:00:00.000Z' })]);

      expect(screen.getByText('Nudged 5 December 2026')).toBeInTheDocument();
    });
  });

  describe('when the connect status varies', () => {
    it.each([
      ['INCOMPLETE', 'Started payout setup but did not finish.'],
      ['RESTRICTED', 'Stripe restricted the payout account.'],
    ] as const)('explains %s', (status, copy) => {
      renderList([item({ connectStatus: status })]);

      expect(screen.getByText(copy)).toBeInTheDocument();
    });
  });

  describe('when the athlete is banned', () => {
    beforeEach(() => renderList([item({ isBanned: true, canNudge: false })]));

    it('flags the ban', () => {
      expect(screen.getByText('Banned')).toBeInTheDocument();
    });

    it('disables nudge with the reason', () => {
      expect(screen.getByRole('button', { name: 'Nudge Adaeze Obi' })).toBeDisabled();
      expect(screen.getByText('Banned athletes cannot be emailed.')).toBeInTheDocument();
    });
  });

  describe('when the email is unverified', () => {
    beforeEach(() => renderList([item({ emailVerified: false, canNudge: false })]));

    it('flags the email', () => {
      expect(screen.getByText('Email unverified')).toBeInTheDocument();
    });

    it('disables nudge with the reason', () => {
      expect(screen.getByRole('button', { name: 'Nudge Adaeze Obi' })).toBeDisabled();
      expect(screen.getByText('Unverified email, cannot be emailed.')).toBeInTheDocument();
    });
  });

  describe('when the list is capped', () => {
    it('shows shown versus total', () => {
      renderList([item()], { total: 130 });

      expect(screen.getByText('Showing 1 of 130')).toBeInTheDocument();
    });
  });

  describe('when nudge is clicked', () => {
    describe('and it succeeds', () => {
      it('shows a notice and asks for a reload', async () => {
        const nudge = vi.fn().mockResolvedValue({ ok: true, value: undefined });
        const onChanged = vi.fn();

        renderList([item()], { api: fakeApi(nudge), onChanged });
        await userEvent.click(screen.getByRole('button', { name: 'Nudge Adaeze Obi' }));

        expect(nudge).toHaveBeenCalledWith('e1');
        expect(await screen.findByText('Nudge email sent to Adaeze Obi.')).toBeInTheDocument();
        expect(onChanged).toHaveBeenCalledTimes(1);
      });
    });

    describe('and the server rejects it', () => {
      it('shows the friendly error and reloads', async () => {
        const nudge = vi.fn().mockResolvedValue({ ok: false, status: 409, code: 'nudge_too_soon' });
        const onChanged = vi.fn();

        renderList([item()], { api: fakeApi(nudge), onChanged });
        await userEvent.click(screen.getByRole('button', { name: 'Nudge Adaeze Obi' }));

        expect(await screen.findByRole('alert')).toHaveTextContent(
          'This athlete was already nudged in the last 24 hours.',
        );
        expect(onChanged).toHaveBeenCalledTimes(1);
      });
    });

    describe('and delivery failed', () => {
      it('shows the error without reloading', async () => {
        const nudge = vi.fn().mockResolvedValue({ ok: false, status: 409, code: 'nudge_delivery_failed' });
        const onChanged = vi.fn();

        renderList([item()], { api: fakeApi(nudge), onChanged });
        await userEvent.click(screen.getByRole('button', { name: 'Nudge Adaeze Obi' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('The email could not be delivered. Try again.');
        expect(onChanged).not.toHaveBeenCalled();
      });
    });

    describe('and the request throws', () => {
      it('shows the connection error', async () => {
        const nudge = vi.fn().mockRejectedValue(new Error('boom'));

        renderList([item()], { api: fakeApi(nudge) });
        await userEvent.click(screen.getByRole('button', { name: 'Nudge Adaeze Obi' }));

        expect(await screen.findByRole('alert')).toHaveTextContent('We could not reach the server.');
      });
    });
  });
});
