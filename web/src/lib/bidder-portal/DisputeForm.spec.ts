import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import type { ApiResult } from '../results/api-result.ts';
import DisputeForm from './DisputeForm.svelte';
import type { RaiseDisputeResponse } from './dispute-api.ts';

type Raise = (reason: string) => Promise<ApiResult<RaiseDisputeResponse>>;

describe('DisputeForm', () => {
  let raise: Mock<Raise>;
  let onraised: Mock<() => void>;
  let onrefresh: Mock<() => void>;
  let onsignedout: Mock<() => void>;

  async function fillAndSubmit(text = 'Photo is of another athlete'): Promise<void> {
    await userEvent.type(screen.getByLabelText('What went wrong?'), text);
    await userEvent.click(screen.getByRole('button', { name: 'Raise dispute' }));
  }

  beforeEach(() => {
    raise = vi.fn<Raise>().mockResolvedValue({
      ok: true,
      value: { disputeId: 'd1', auctionId: 'auc_1', status: 'OPEN' },
    });
    onraised = vi.fn<() => void>();
    onrefresh = vi.fn<() => void>();
    onsignedout = vi.fn<() => void>();
    render(DisputeForm, { props: { raise, onraised, onrefresh, onsignedout } });
  });

  it('associates label and hint and limits length', () => {
    const field = screen.getByLabelText('What went wrong?');

    expect(field).toHaveAttribute('maxlength', '1000');
    expect(field).toHaveAccessibleDescription('Be specific. Staff read this before deciding.');
  });

  it('explains the effect before submitting', () => {
    expect(screen.getByText(/pauses payout to the athlete/)).toBeInTheDocument();
  });

  describe('when the reason is blank', () => {
    it('disables submit', async () => {
      expect(screen.getByRole('button', { name: 'Raise dispute' })).toBeDisabled();

      await userEvent.type(screen.getByLabelText('What went wrong?'), '   ');

      expect(screen.getByRole('button', { name: 'Raise dispute' })).toBeDisabled();
    });
  });

  it('counts characters', async () => {
    await userEvent.type(screen.getByLabelText('What went wrong?'), 'abc');

    expect(screen.getByText('3/1000')).toBeInTheDocument();
  });

  describe('when the dispute is raised', () => {
    it('sends the trimmed reason once and emits onraised', async () => {
      await fillAndSubmit('  bad proof  ');

      expect(raise).toHaveBeenCalledExactlyOnceWith('bad proof');
      expect(onraised).toHaveBeenCalledTimes(1);
    });
  });

  describe('when the server says a dispute is already open', () => {
    it('refreshes the page data with a notice', async () => {
      raise.mockResolvedValue({ ok: false, status: 409, code: 'dispute_already_open' });
      await fillAndSubmit();

      expect(onrefresh).toHaveBeenCalledExactlyOnceWith('A dispute is already open for this auction.');
      expect(onraised).not.toHaveBeenCalled();
    });
  });

  describe('when the token is rejected', () => {
    it('signs out', async () => {
      raise.mockResolvedValue({ ok: false, status: 401, code: 'bidder_token_required' });
      await fillAndSubmit();

      expect(onsignedout).toHaveBeenCalledTimes(1);
    });
  });

  describe('when validation fails on the server', () => {
    it('shows an inline alert', async () => {
      raise.mockResolvedValue({ ok: false, status: 400, code: 'validation_failed' });
      await fillAndSubmit();

      expect(screen.getByRole('alert')).toHaveTextContent('Describe what went wrong');
      expect(screen.getByLabelText('What went wrong?')).toHaveAttribute('aria-invalid', 'true');
    });
  });

  describe('when throttled', () => {
    it('shows the wait message and keeps the text', async () => {
      raise.mockResolvedValue({ ok: false, status: 429, code: 'ThrottlerException' });
      await fillAndSubmit('keep me');

      expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts');
      expect(screen.getByLabelText('What went wrong?')).toHaveValue('keep me');
    });
  });

  describe('while sending', () => {
    it('disables submit so a second click is ignored', async () => {
      raise.mockReturnValue(new Promise(() => undefined));
      await fillAndSubmit();

      expect(screen.getByRole('button', { name: 'Sending…' })).toBeDisabled();
      expect(raise).toHaveBeenCalledTimes(1);
    });
  });
});
