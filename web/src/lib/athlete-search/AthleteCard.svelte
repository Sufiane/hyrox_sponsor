<script lang="ts">
  import type { AthleteSearchItem } from '@hyrox-sponsor/shared/athlete-search';
  import { formatDollars, hasWholeDollars } from '../athletes/format-dollars.ts';
  import CountryFlag from '../athletes/CountryFlag.svelte';
  import TrustBadge from '../trust/TrustBadge.svelte';
  import { BADGE_BASE_CLASS, BADGE_SUCCESS_CLASS, CARD_CLASS, FOCUS_RING_CLASS } from '../ui/ui-classes.ts';

  interface Props {
    athlete: AthleteSearchItem;
  }

  let { athlete }: Props = $props();

  const races = $derived(`${athlete.upcomingRaceCount} upcoming ${athlete.upcomingRaceCount === 1 ? 'race' : 'races'}`);
</script>

<li>
  <a
    class="{CARD_CLASS} flex min-h-11 flex-col gap-3 hover:bg-surface-muted sm:flex-row sm:items-center sm:justify-between {FOCUS_RING_CLASS}"
    href={`/athletes/${encodeURIComponent(athlete.id)}`}
  >
    <span class="flex min-w-0 flex-col gap-1">
      <span class="flex min-w-0 items-baseline gap-2">
        <span class="truncate text-lg font-black tracking-tight">{athlete.displayName}</span>
        <span class="shrink-0 text-sm text-ink-soft"><CountryFlag country={athlete.country} /></span>
      </span>
      <span class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-soft">
        {#if hasWholeDollars(athlete.lifetimeSponsorshipCents)}
          <span>Sponsored {formatDollars(athlete.lifetimeSponsorshipCents)}</span>
        {/if}
        {#if athlete.upcomingRaceCount > 0}
          <span>{races}</span>
        {/if}
        {#if athlete.hasOpenAuctions}
          <span class="{BADGE_BASE_CLASS} {BADGE_SUCCESS_CLASS}">Open auctions</span>
        {/if}
      </span>
    </span>
    <span class="sm:w-60 sm:shrink-0">
      <TrustBadge score={athlete.trust.score} band={athlete.trust.band} compact />
    </span>
  </a>
</li>
