<script lang="ts">
  import {
    ATHLETE_SEARCH_GENDERS,
    ATHLETE_SEARCH_RACE_WITHIN_DAYS,
    ATHLETE_SEARCH_TRUST_BANDS,
    RACE_DIVISIONS,
  } from '@hyrox-sponsor/shared/athlete-search';
  import { bandLabel } from '../trust/trust-labels.ts';
  import { countryName } from '../account-profile/country-options.ts';
  import CountryFlag from '../athletes/CountryFlag.svelte';
  import { divisionLabel } from '../results/division-label.ts';
  import { FOCUS_RING_CLASS, LINK_CLASS, SECONDARY_BUTTON_CLASS, SELECTED_CHIP_CLASS } from '../ui/ui-classes.ts';
  import type { AthleteSearchParams } from './athlete-search-api.ts';
  import type { PublicRaceListItem } from '../results/results-types.ts';
  import { buildSearchHref, hasActiveFilters } from './athlete-search-url.ts';

  interface Props {
    params: AthleteSearchParams;
    races?: PublicRaceListItem[];
  }

  const CHIP_LAYOUT = 'inline-flex min-h-11 shrink-0 items-center whitespace-nowrap';
  const SELECTED = `${SELECTED_CHIP_CLASS} ${CHIP_LAYOUT} ${FOCUS_RING_CLASS}`;
  const UNSELECTED = `${SECONDARY_BUTTON_CLASS} ${CHIP_LAYOUT} rounded-full! hover:bg-surface-muted`;

  const GENDER_LABELS = { men: 'Men', women: 'Women', mixed: 'Mixed' } as const;
  const WITHIN_OPTIONS = [
    { days: null, label: 'Any time' },
    ...ATHLETE_SEARCH_RACE_WITHIN_DAYS.map((days) => ({ days, label: `Next ${days} days` })),
  ];

  let { params, races = [] }: Props = $props();

  const raceName = $derived(races.find((race) => race.id === params.raceId)?.name ?? 'Race filter');
</script>

<nav aria-label="Filters" class="flex flex-col gap-2">
  <ul class="-mx-4 flex gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
    {#if params.country != null}
      <li class="shrink-0">
        <a
          class={SELECTED}
          aria-label={`Remove country filter: ${countryName(params.country)}`}
          href={buildSearchHref(params, { country: null })}
          >Country: <span class="ml-1.5"><CountryFlag country={params.country} /></span>
          <span aria-hidden="true" class="ml-2">&times;</span></a
        >
      </li>
    {/if}
    <li class="shrink-0">
      <a
        class={params.hasOpenAuctions ? SELECTED : UNSELECTED}
        aria-current={params.hasOpenAuctions ? 'true' : undefined}
        href={buildSearchHref(params, { hasOpenAuctions: !params.hasOpenAuctions })}>Open auctions</a
      >
    </li>
    {#each ATHLETE_SEARCH_GENDERS as gender (gender)}
      {@const selected = params.gender === gender}
      <li class="shrink-0">
        <a
          class={selected ? SELECTED : UNSELECTED}
          aria-current={selected ? 'true' : undefined}
          href={buildSearchHref(params, { gender: selected ? null : gender })}>{GENDER_LABELS[gender]}</a
        >
      </li>
    {/each}
    {#each RACE_DIVISIONS as division (division)}
      {@const selected = params.division === division}
      <li class="shrink-0">
        <a
          class={selected ? SELECTED : UNSELECTED}
          aria-current={selected ? 'true' : undefined}
          href={buildSearchHref(params, { division: selected ? null : division })}>{divisionLabel(division)}</a
        >
      </li>
    {/each}
    {#if params.raceId != null}
      <li class="shrink-0">
        <a class={SELECTED} aria-label="Remove race filter" href={buildSearchHref(params, { raceId: null })}
          >{raceName} <span aria-hidden="true" class="ml-2">&times;</span></a
        >
      </li>
    {/if}
  </ul>
  <ul class="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
    <li class="shrink-0 text-sm text-ink-soft">Race within</li>
    {#each WITHIN_OPTIONS as option (option.label)}
      {@const selected = params.raceWithinDays === option.days}
      <li class="shrink-0">
        <a
          class={selected ? SELECTED : UNSELECTED}
          aria-current={selected ? 'true' : undefined}
          href={buildSearchHref(params, { raceWithinDays: option.days })}>{option.label}</a
        >
      </li>
    {/each}
  </ul>
  <ul class="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-2 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0">
    <li class="shrink-0 text-sm text-ink-soft">Trust</li>
    {#each ATHLETE_SEARCH_TRUST_BANDS as band (band)}
      {@const selected = params.trustBand === band}
      <li class="shrink-0">
        <a
          class={selected ? SELECTED : UNSELECTED}
          aria-current={selected ? 'true' : undefined}
          href={buildSearchHref(params, { trustBand: selected ? null : band })}>{bandLabel(band)}</a
        >
      </li>
    {/each}
  </ul>
  {#if hasActiveFilters(params)}
    <p class="text-sm">
      <a
        class={LINK_CLASS}
        href={buildSearchHref(params, {
          raceId: null,
          division: null,
          gender: null,
          raceWithinDays: null,
          trustBand: null,
          country: null,
          hasOpenAuctions: false,
        })}>Clear filters</a
      >
    </p>
  {/if}
</nav>
