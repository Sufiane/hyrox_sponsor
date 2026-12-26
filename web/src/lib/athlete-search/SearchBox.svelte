<script lang="ts">
  import { goto } from '$app/navigation';
  import { ATHLETE_SEARCH_QUERY_MAX_LENGTH, defaultDirFor } from '@hyrox-sponsor/shared/athlete-search';
  import type { AthleteSearchSort } from '@hyrox-sponsor/shared/athlete-search';
  import { isCountryCode } from '@hyrox-sponsor/shared/country';
  import type { CountryCodeValue } from '@hyrox-sponsor/shared/country';
  import { onDestroy, untrack } from 'svelte';
  import { countryOptions } from '../account-profile/country-options.ts';
  import type { PublicRaceListItem } from '../results/results-types.ts';
  import {
    FOCUS_RING_ON_DARK_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_ON_DARK_CLASS,
  } from '../ui/ui-classes.ts';
  import type { AthleteSearchParams } from './athlete-search-api.ts';
  import { buildSearchHref } from './athlete-search-url.ts';
  import { DebouncedNavigator } from './debounced-navigator.ts';
  import { dirToggleLabel, SORT_OPTIONS } from './sort-options.ts';
  import RacePicker from './RacePicker.svelte';

  interface Props {
    params: AthleteSearchParams;
    races?: PublicRaceListItem[];
  }

  const DEBOUNCE_MS = 350;
  const GOTO_OPTIONS = { replace: true, reset: false };
  let { params, races = [] }: Props = $props();

  let text = $state(untrack(() => params.q));
  let lastSent = untrack(() => params.q);

  const navigator = new DebouncedNavigator(
    DEBOUNCE_MS,
    (value: string) => {
      lastSent = value;
      void goto(buildSearchHref(params, { q: value }), GOTO_OPTIONS);
    },
    untrack(() => params.q),
  );

  $effect(() => {
    if (params.q !== lastSent) {
      lastSent = params.q;
      text = params.q;
    }
  });

  const countries = countryOptions();
  const nextDir = $derived(params.dir === 'asc' ? 'desc' : 'asc');
  const dirLabel = $derived(dirToggleLabel(params.sort, params.dir));
  const hasRace = $derived(params.raceId != null);

  onDestroy(() => navigator.cancel());

  function onRaceChange(raceId: string | null): void {
    navigator.cancel();
    void goto(buildSearchHref(params, { q: text.trim(), raceId }), GOTO_OPTIONS);
  }

  function onSortChange(event: Event & { currentTarget: HTMLSelectElement }): void {
    navigator.cancel();
    void goto(
      buildSearchHref(params, { q: text.trim(), sort: event.currentTarget.value as AthleteSearchSort }),
      GOTO_OPTIONS,
    );
  }

  function onCountryChange(event: Event & { currentTarget: HTMLSelectElement }): void {
    const value = event.currentTarget.value;
    const country: CountryCodeValue | null = isCountryCode(value) ? value : null;

    navigator.cancel();
    void goto(buildSearchHref(params, { q: text.trim(), country }), GOTO_OPTIONS);
  }
</script>

<form method="GET" action="/athletes" role="search" class="flex flex-col gap-3">
  <div class="flex flex-col gap-1">
    <label for="athlete-q" class="{LABEL_CLASS} text-white!">Search athletes by name</label>
    <div class="flex gap-2">
      <input
        id="athlete-q"
        type="search"
        name="q"
        class="{INPUT_CLASS} min-h-11 min-w-0 flex-1 text-base!"
        maxlength={ATHLETE_SEARCH_QUERY_MAX_LENGTH}
        autocomplete="off"
        placeholder="Search athletes by name"
        bind:value={text}
        oninput={() => navigator.push(text)}
      />
      <button type="submit" class="{PRIMARY_BUTTON_ON_DARK_CLASS} min-h-11 px-5">Search</button>
    </div>
  </div>
  {#if params.division != null}
    <input type="hidden" name="division" value={params.division} />
  {/if}
  {#if races.length === 0 && params.raceId != null}
    <input type="hidden" name="raceId" value={params.raceId} />
  {/if}
  {#if params.hasOpenAuctions}
    <input type="hidden" name="hasOpenAuctions" value="1" />
  {/if}
  {#if params.gender != null}
    <input type="hidden" name="gender" value={params.gender} />
  {/if}
  {#if params.raceWithinDays != null}
    <input type="hidden" name="raceWithinDays" value={params.raceWithinDays} />
  {/if}
  {#if params.trustBand != null}
    <input type="hidden" name="trustBand" value={params.trustBand} />
  {/if}
  {#if params.dir !== defaultDirFor(params.sort)}
    <input type="hidden" name="dir" value={params.dir} />
  {/if}
  {#if races.length > 0}
    <RacePicker {races} raceId={params.raceId} onchange={onRaceChange} />
  {/if}
  <div class="flex flex-wrap items-center gap-2">
    <label for="athlete-country" class="text-sm text-white/80">Country</label>
    <select
      id="athlete-country"
      name="country"
      class="{INPUT_CLASS} min-h-11 min-w-0 max-w-full"
      value={params.country ?? ''}
      onchange={onCountryChange}
    >
      <option value="">Any country</option>
      {#each countries as option (option.code)}
        <option value={option.code}>{option.name}</option>
      {/each}
    </select>
    <label for="athlete-sort" class="text-sm text-white/80">Sort by</label>
    <select
      id="athlete-sort"
      name="sort"
      class="{INPUT_CLASS} min-h-11 min-w-0"
      value={params.sort}
      aria-describedby={hasRace ? undefined : 'athlete-sort-hint'}
      onchange={onSortChange}
    >
      {#each SORT_OPTIONS as option (option.value)}
        <option value={option.value} disabled={option.requiresRace && !hasRace}>{option.label}</option>
      {/each}
    </select>
    <a
      class="inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-white/40 text-white hover:bg-white/10 {FOCUS_RING_ON_DARK_CLASS}"
      href={buildSearchHref(params, { dir: nextDir })}
      aria-label={dirLabel}
      title={dirLabel}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        class="size-5 fill-none stroke-current stroke-2 {params.dir === 'desc' ? 'rotate-180' : ''}"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    </a>
    {#if !hasRace}
      <p id="athlete-sort-hint" class="basis-full text-xs text-white/70">
        Pick a race first to sort by race finish position.
      </p>
    {/if}
  </div>
</form>
