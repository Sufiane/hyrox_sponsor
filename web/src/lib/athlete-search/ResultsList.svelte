<script lang="ts">
  import {
    BANNER_DANGER_CLASS,
    BANNER_WARN_CLASS,
    LINK_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import AthleteCard from './AthleteCard.svelte';
  import type { AthleteSearchData } from './athlete-search-loader.ts';
  import { buildSearchHref, hasActiveFilters } from './athlete-search-url.ts';

  interface Props {
    data: AthleteSearchData;
    loading: boolean;
  }

  let { data, loading }: Props = $props();

  const params = $derived(data.params);
  const items = $derived(data.page?.items ?? []);
  const nextCursor = $derived(data.page?.nextCursor ?? null);
  const searchActive = $derived(params.q !== '' || hasActiveFilters(params));
  const retryHref = $derived(buildSearchHref(params, { cursor: params.cursor }));
</script>

<section aria-labelledby="results-heading" class="flex flex-col gap-4">
  <h2 id="results-heading" class="sr-only">Athletes</h2>

  {#if loading}
    <p role="status" class="text-sm text-ink-soft">Searching...</p>
  {/if}

  {#if data.status === 'rate_limited'}
    <div role="alert" class={BANNER_WARN_CLASS}>Too many searches. Try again in a minute.</div>
  {:else if data.status === 'invalid'}
    <div role="alert" class="{BANNER_WARN_CLASS} flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>That search could not be understood.</span>
      <a class={LINK_CLASS} href="/athletes">Reset search</a>
    </div>
  {:else if data.status === 'unavailable'}
    <div role="alert" class="{BANNER_DANGER_CLASS} flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>Search is unavailable right now.</span>
      <a class={LINK_CLASS} href={retryHref}>Try again</a>
    </div>
  {:else if items.length === 0}
    <div role="status" class="flex flex-col gap-2 border-y border-line py-8 text-center">
      {#if searchActive}
        <p class="font-bold text-ink">No athletes match your search.</p>
        <p class="text-sm text-ink-soft">Try a shorter name or remove a filter.</p>
        <p><a class={LINK_CLASS} href="/athletes">Clear search and filters</a></p>
      {:else}
        <p class="font-bold text-ink">No athletes are listed yet.</p>
        <p class="text-sm text-ink-soft">Athletes appear here once their race entry is verified.</p>
      {/if}
    </div>
  {:else}
    <ul aria-busy={loading} class="flex flex-col gap-3 transition-opacity {loading ? 'opacity-60' : ''}">
      {#each items as athlete (athlete.id)}
        <AthleteCard {athlete} />
      {/each}
    </ul>
  {/if}

  {#if data.status === 'ok' && (nextCursor != null || params.cursor != null)}
    <nav aria-label="Pagination" class="flex flex-wrap items-center gap-3">
      {#if params.cursor != null}
        <a
          class="{SECONDARY_BUTTON_CLASS} min-h-10 inline-flex items-center"
          href={buildSearchHref(params, { cursor: null })}>Back to first page</a
        >
      {/if}
      {#if nextCursor != null}
        <a
          class="{PRIMARY_BUTTON_CLASS} min-h-10 inline-flex items-center"
          href={buildSearchHref(params, { cursor: nextCursor })}>Next athletes</a
        >
      {/if}
    </nav>
  {/if}
</section>
