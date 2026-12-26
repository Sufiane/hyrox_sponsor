<script lang="ts">
  import type { PayoutHoldKind } from '../connect/connect-api.ts';
  import {
    BADGE_BASE_CLASS,
    BADGE_DANGER_CLASS,
    BADGE_NEUTRAL_CLASS,
    BADGE_SUCCESS_CLASS,
    BADGE_WARN_CLASS,
    CARD_CLASS,
    FOCUS_RING_CLASS,
    SECONDARY_BUTTON_CLASS,
    TABLE_CELL_CLASS,
    TABLE_HEAD_CLASS,
  } from '../ui/ui-classes.ts';
  import { divisionLabel } from './division-label.ts';
  import { formatRaceDate } from './format-race-date.ts';
  import type { BibVerificationStatus, OwnEntry, ResultStatus } from './results-types.ts';

  interface Props {
    entries: OwnEntry[];
    holdKinds?: Record<string, PayoutHoldKind> | null;
  }

  let { entries, holdKinds = null }: Props = $props();

  type Status = BibVerificationStatus | ResultStatus;

  const STATUS_LABELS: Record<Status, string> = {
    PENDING: 'Awaiting review',
    VERIFIED: 'Verified',
    REJECTED: 'Rejected',
  };

  const STATUS_BADGES: Record<Status, string> = {
    PENDING: BADGE_WARN_CLASS,
    VERIFIED: BADGE_SUCCESS_CLASS,
    REJECTED: BADGE_DANGER_CLASS,
  };

  const HOLD_LABELS: Record<PayoutHoldKind, string> = {
    AWAITING_OPEN: 'Auction waiting to open',
    AWAITING_PAYOUT: 'Payout on hold',
  };

  function resultLabel(entry: OwnEntry): string {
    return entry.resultStatus == null ? 'No result' : STATUS_LABELS[entry.resultStatus];
  }

  function resultBadge(entry: OwnEntry): string {
    return entry.resultStatus == null ? BADGE_NEUTRAL_CLASS : STATUS_BADGES[entry.resultStatus];
  }

  function actionLabel(entry: OwnEntry): string {
    return entry.resultStatus == null ? 'Add result' : 'Edit result';
  }

  function actionHref(entry: OwnEntry): string {
    return `/results/submit/${encodeURIComponent(entry.raceEntryId)}`;
  }
</script>

{#if entries.length === 0}
  <div class="flex max-w-md flex-col gap-2 text-sm text-ink-soft">
    <p>You have no race entries yet.</p>
    <p>Entries are created when you log a race. Logging a race from the website is not available yet.</p>
  </div>
{:else}
  <ul class="flex flex-col gap-3 md:hidden" aria-label="Your race entries">
    {#each entries as entry (entry.raceEntryId)}
      <li class="{CARD_CLASS} flex flex-col gap-3">
        <div class="flex flex-col gap-0.5">
          <p class="font-semibold">{entry.raceName}</p>
          <p class="text-sm text-ink-soft">
            {formatRaceDate(entry.raceDate, entry.timezone)} &middot; {divisionLabel(entry.division)}
          </p>
        </div>
        <ul class="flex flex-wrap gap-2" aria-label="Status">
          <li class="{BADGE_BASE_CLASS} {STATUS_BADGES[entry.bibVerificationStatus]}">
            Bib: {STATUS_LABELS[entry.bibVerificationStatus]}
          </li>
          <li class="{BADGE_BASE_CLASS} {resultBadge(entry)}">Result: {resultLabel(entry)}</li>
          {#if holdKinds?.[entry.raceEntryId] != null}
            <li class="{BADGE_BASE_CLASS} {BADGE_WARN_CLASS}">{HOLD_LABELS[holdKinds[entry.raceEntryId]]}</li>
          {/if}
        </ul>
        <a
          class="{SECONDARY_BUTTON_CLASS} inline-flex min-h-11 items-center justify-center text-center no-underline"
          href={actionHref(entry)}
          aria-label="{actionLabel(entry)} for {entry.raceName}"
        >
          {actionLabel(entry)}
        </a>
      </li>
    {/each}
  </ul>

  <div class="hidden overflow-x-auto md:block">
    <table class="w-full border-collapse text-sm">
      <caption class="sr-only">Your race entries</caption>
      <thead class="border-b border-line-strong">
        <tr>
          <th scope="col" class={TABLE_HEAD_CLASS}>Race</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Date</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Division</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Bib</th>
          <th scope="col" class={TABLE_HEAD_CLASS}>Result</th>
          {#if holdKinds != null}
            <th scope="col" class={TABLE_HEAD_CLASS}>Payout</th>
          {/if}
          <th scope="col" class={TABLE_HEAD_CLASS}><span class="sr-only">Action</span></th>
        </tr>
      </thead>
      <tbody class="divide-y divide-line">
        {#each entries as entry (entry.raceEntryId)}
          <tr>
            <th scope="row" class={`${TABLE_CELL_CLASS} text-left font-medium`}>{entry.raceName}</th>
            <td class={TABLE_CELL_CLASS}>{formatRaceDate(entry.raceDate, entry.timezone)}</td>
            <td class={TABLE_CELL_CLASS}>{divisionLabel(entry.division)}</td>
            <td class={TABLE_CELL_CLASS}>{STATUS_LABELS[entry.bibVerificationStatus]}</td>
            <td class={TABLE_CELL_CLASS}>{resultLabel(entry)}</td>
            {#if holdKinds != null}
              <td class={TABLE_CELL_CLASS}>
                {holdKinds[entry.raceEntryId] == null ? '-' : HOLD_LABELS[holdKinds[entry.raceEntryId]]}
              </td>
            {/if}
            <td class={TABLE_CELL_CLASS}>
              <a
                class="underline {FOCUS_RING_CLASS}"
                href={actionHref(entry)}
                aria-label="{actionLabel(entry)} for {entry.raceName}"
              >
                {actionLabel(entry)}
              </a>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
