<script lang="ts">
  import { PRIMARY_BUTTON_CLASS } from '../auth/auth-classes.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { authedStaffBlockedPayoutApi } from './authed-staff-blocked-payout-api.ts';
  import { staffBlockedPayoutErrorMessage } from './staff-blocked-payout-errors.ts';
  import type { ConnectStatus } from '../connect/connect-api.ts';
  import type { StaffBlockedPayoutApi } from './staff-blocked-payout-api.ts';
  import type { StaffBlockedPayoutItem } from './staff-blocked-payout-types.ts';

  interface Props {
    items: StaffBlockedPayoutItem[];
    total: number;
    api?: StaffBlockedPayoutApi;
    onChanged: () => void;
  }

  let { items, total, api = authedStaffBlockedPayoutApi(), onChanged }: Props = $props();

  const REMINDER_CAP = 3;
  const STALE_CODES = new Set(['blocked_payout_not_found', 'nudge_too_soon']);
  const STATUS_COPY: Record<ConnectStatus, string> = {
    NOT_STARTED: 'Has not started payout setup.',
    INCOMPLETE: 'Started payout setup but did not finish.',
    RESTRICTED: 'Stripe restricted the payout account.',
    READY: 'Payout account is ready.',
  };

  let nudgingId = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let noticeError = $state<string | null>(null);

  function plural(count: number, noun: string): string {
    return `${count} ${noun}${count === 1 ? '' : 's'}`;
  }

  function reminderLabel(item: StaffBlockedPayoutItem): string {
    if (item.remindersExhausted) {
      return `Reminders exhausted (${item.remindersSent}/${REMINDER_CAP})`;
    }

    return `${item.remindersSent}/${REMINDER_CAP} sent`;
  }

  function disabledReason(item: StaffBlockedPayoutItem): string | null {
    if (item.canNudge) {
      return null;
    }

    if (item.isBanned) {
      return 'Banned athletes cannot be emailed.';
    }

    return 'Unverified email, cannot be emailed.';
  }

  async function nudge(item: StaffBlockedPayoutItem): Promise<void> {
    nudgingId = item.raceEntryId;
    notice = null;
    noticeError = null;

    try {
      const result = await api.nudge(item.raceEntryId);

      if (result.ok) {
        notice = `Nudge email sent to ${item.athlete.name}.`;
        onChanged();
      } else {
        noticeError = staffBlockedPayoutErrorMessage(result.code, result.status);

        if (STALE_CODES.has(result.code)) {
          onChanged();
        }
      }
    } catch {
      noticeError = staffBlockedPayoutErrorMessage('request_failed');
    } finally {
      nudgingId = null;
    }
  }
</script>

{#if noticeError != null}
  <p role="alert" class="text-sm text-red-700">{noticeError}</p>
{/if}

{#if notice != null}
  <p role="status" class="text-sm text-slate-700">{notice}</p>
{/if}

{#if items.length === 0}
  <p class="max-w-md text-sm text-slate-700">No blocked payouts.</p>
{:else}
  {#if total > items.length}
    <p class="max-w-md text-sm text-slate-700">Showing {items.length} of {total}</p>
  {/if}

  <ul class="flex flex-col gap-3">
    {#each items as item (item.raceEntryId)}
      {@const reason = disabledReason(item)}
      <li
        class="flex flex-col gap-3 rounded border border-slate-300 bg-white p-3 text-slate-900 sm:flex-row sm:justify-between"
      >
        <div class="flex min-w-0 flex-col gap-1">
          <span class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{item.athlete.name}</span>
            {#if item.isBanned}
              <span class="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-900">Banned</span>
            {/if}
            {#if !item.emailVerified}
              <span class="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">Email unverified</span
              >
            {/if}
          </span>
          <span class="text-sm break-all text-slate-700">{item.athlete.email}</span>
          <span class="text-sm text-slate-700">{item.raceName}</span>
          <span class="text-sm text-slate-900">{STATUS_COPY[item.connectStatus]}</span>
          <span class="text-sm text-slate-700">
            {plural(item.waitingCount, 'sponsorship')} waiting
          </span>
          <span class="text-sm text-slate-700">{plural(item.daysWaiting, 'day')}</span>
          <span class="text-sm text-slate-700">{reminderLabel(item)}</span>
          <span class="text-sm text-slate-700">
            {item.lastStaffNudgeAt == null ? 'Never nudged' : `Nudged ${formatRaceDate(item.lastStaffNudgeAt, 'UTC')}`}
          </span>
        </div>
        <div class="flex flex-col items-start gap-1 sm:items-end">
          <button
            type="button"
            class={PRIMARY_BUTTON_CLASS}
            disabled={!item.canNudge || nudgingId != null}
            aria-describedby={reason == null ? undefined : `nudge-reason-${item.raceEntryId}`}
            aria-label={`Nudge ${item.athlete.name}`}
            onclick={() => void nudge(item)}
          >
            {nudgingId === item.raceEntryId ? 'Sending...' : 'Nudge'}
          </button>
          {#if reason != null}
            <span id={`nudge-reason-${item.raceEntryId}`} class="max-w-48 text-xs text-slate-700 sm:text-right">
              {reason}
            </span>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
{/if}
