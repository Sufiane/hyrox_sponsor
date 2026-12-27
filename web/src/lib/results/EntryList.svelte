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
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
    TABLE_CELL_CLASS,
    TABLE_HEAD_CLASS,
  } from '../ui/ui-classes.ts';
  import { entryActions } from '../entries/entry-next-action.ts';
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

  const ACTION_BASE_CLASS = 'inline-flex min-h-11 items-center justify-center text-center';
  const LEAD_ACTION_CLASS = `${SECONDARY_BUTTON_CLASS} ${ACTION_BASE_CLASS} no-underline`;
  const EXTRA_ACTION_CLASS = `text-sm font-medium underline ${FOCUS_RING_CLASS} ${ACTION_BASE_CLASS}`;

  function resultLabel(entry: OwnEntry): string {
    return entry.resultStatus == null ? 'No result' : STATUS_LABELS[entry.resultStatus];
  }

  function resultBadge(entry: OwnEntry): string {
    return entry.resultStatus == null ? BADGE_NEUTRAL_CLASS : STATUS_BADGES[entry.resultStatus];
  }
</script>

{#if entries.length === 0}
  <div class="flex max-w-md flex-col items-start gap-3 text-sm text-ink-soft">
    <p>You have no race entries yet.</p>
    <p>Add the race you are entering and we will guide you through the bib check.</p>
    <a class="{PRIMARY_BUTTON_CLASS} inline-flex min-h-11 items-center no-underline" href="/account/entries/new">
      Add race
    </a>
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
        <div class="flex flex-col gap-2">
          {#each entryActions(entry) as action, index (action.label)}
            <a
              class={index === 0 ? LEAD_ACTION_CLASS : EXTRA_ACTION_CLASS}
              href={action.href}
              aria-label="{action.label} for {entry.raceName}"
            >
              {action.label}
            </a>
          {/each}
        </div>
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
              <div class="flex flex-col items-start">
                {#each entryActions(entry) as action (action.label)}
                  <a
                    class="inline-flex min-h-11 items-center underline {FOCUS_RING_CLASS}"
                    href={action.href}
                    aria-label="{action.label} for {entry.raceName}"
                  >
                    {action.label}
                  </a>
                {/each}
              </div>
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}
