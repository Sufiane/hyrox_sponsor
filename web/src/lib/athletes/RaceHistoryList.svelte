<script lang="ts">
  import { divisionLabel } from '../results/division-label.ts';
  import { formatFinishTime } from '../results/format-finish-time.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import type { ProfileEntry } from './athlete-profile-api.ts';

  interface Props {
    entries: ProfileEntry[];
    truncated: boolean;
    now?: Date;
  }

  let { entries, truncated, now = new Date() }: Props = $props();

  function raceHref(entry: ProfileEntry): string {
    return `/results/${encodeURIComponent(entry.raceId)}?division=${encodeURIComponent(entry.division)}`;
  }

  function pendingLabel(entry: ProfileEntry): string {
    return new Date(entry.date).getTime() > now.getTime() ? 'Upcoming' : 'No result yet';
  }
</script>

<ul class="flex flex-col divide-y divide-slate-300 border-y border-slate-300">
  {#each entries as entry (`${entry.raceId}:${entry.division}`)}
    <li class="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:justify-between">
      <span class="flex flex-col">
        <a
          class="font-medium text-slate-900 underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
          href={raceHref(entry)}>{entry.raceName}</a
        >
        <span class="text-sm text-slate-700">
          {entry.location} &middot; {formatRaceDate(entry.date, entry.timezone)} &middot; {divisionLabel(
            entry.division,
          )}
        </span>
      </span>
      <span class="text-sm text-slate-700">
        {#if entry.result == null}
          {pendingLabel(entry)}
        {:else}
          <span class="font-medium tabular-nums text-slate-900">{formatFinishTime(entry.result.finishTimeSeconds)}</span
          >
          &middot; {entry.result.verified ? 'Verified' : 'Unverified'}
        {/if}
      </span>
    </li>
  {/each}
</ul>

{#if truncated}
  <p class="mt-3 text-sm text-slate-700">Showing the {entries.length} most recent races</p>
{/if}
