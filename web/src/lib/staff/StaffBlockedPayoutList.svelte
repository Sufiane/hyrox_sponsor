<script lang="ts">
  import { PRIMARY_BUTTON_CLASS } from '../auth/auth-classes.ts';
  import { formatDollars } from '../athletes/format-dollars.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { authedStaffBlockedPayoutApi } from './authed-staff-blocked-payout-api.ts';
  import { staffBlockedPayoutErrorMessage } from './staff-blocked-payout-errors.ts';
  import { STAFF_PANEL_CLASS, STAFF_STAT_LABEL_CLASS } from '../ui/ui-classes.ts';
  import StaffStateMessage from './kit/StaffStateMessage.svelte';
  import StaffStat from './kit/StaffStat.svelte';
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

  function daysLabel(days: number): string {
    return `${days} day${days === 1 ? '' : 's'}`;
  }

  function reminderLabel(item: StaffBlockedPayoutItem): string {
    if (item.remindersExhausted) {
      return `Exhausted (${item.remindersSent}/${REMINDER_CAP})`;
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
  <p role="alert" class="text-sm text-danger">{noticeError}</p>
{/if}

{#if notice != null}
  <p role="status" class="text-sm text-ink-soft">{notice}</p>
{/if}

{#if items.length === 0}
  <StaffStateMessage variant="empty" message="No blocked payouts." />
{:else}
  {#if total > items.length}
    <p class="max-w-md text-sm text-ink-soft">Showing {items.length} of {total}</p>
  {/if}

  <ul class="flex flex-col gap-3">
    {#each items as item (item.raceEntryId)}
      {@const reason = disabledReason(item)}
      <li class={`${STAFF_PANEL_CLASS} flex flex-col gap-3 sm:flex-row sm:justify-between`}>
        <div class="flex min-w-0 flex-col gap-2">
          <span class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{item.athlete.name}</span>
            {#if item.isBanned}
              <span class="rounded bg-danger-bg px-1.5 py-0.5 text-xs font-medium text-danger-ink">Banned</span>
            {/if}
            {#if !item.emailVerified}
              <span class="rounded bg-alert-bg px-1.5 py-0.5 text-xs font-medium text-alert-ink">Email unverified</span>
            {/if}
          </span>
          <span class="text-sm break-all text-ink-soft">{item.athlete.email}</span>
          <span class="text-sm text-ink-soft">{item.raceName}</span>
          <dl class="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
            <StaffStat label="Payout status" value={STATUS_COPY[item.connectStatus]} />
            <StaffStat label="Waiting sponsorships" value={String(item.waitingCount)} />
            <StaffStat label="Days waiting" value={daysLabel(item.daysWaiting)} />
            <StaffStat label="Reminders sent" value={reminderLabel(item)} />
            {#if item.amountAtRiskCents != null}
              <StaffStat label="Held (gross)" value={formatDollars(item.amountAtRiskCents)} />
            {/if}
          </dl>
          <span class={STAFF_STAT_LABEL_CLASS}>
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
            <span id={`nudge-reason-${item.raceEntryId}`} class="max-w-48 text-xs text-ink-soft sm:text-right">
              {reason}
            </span>
          {/if}
        </div>
      </li>
    {/each}
  </ul>
{/if}
