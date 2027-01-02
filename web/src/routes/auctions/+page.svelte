<script lang="ts">
  import AuctionCard from '../../lib/auctions/AuctionCard.svelte';
  import AuctionFilters from '../../lib/auctions/AuctionFilters.svelte';
  import { auctionListHref } from '../../lib/auctions/auction-list-url.ts';
  import Seo from '../../lib/seo/Seo.svelte';
  import PageHeader from '../../lib/shell/PageHeader.svelte';
  import {
    BANNER_DANGER_CLASS,
    BANNER_WARN_CLASS,
    LINK_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../../lib/ui/ui-classes.ts';

  let { data } = $props();

  const items = $derived(data.page?.items ?? []);
  const nextCursor = $derived(data.page?.nextCursor ?? null);
</script>

<Seo
  title="Auctions | Hyrox Sponsor"
  description="Bid for a sponsor spot on a Hyrox athlete's body zone. A bid places a hold on your card, not a charge."
  path="/auctions"
/>

<div class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">
  <PageHeader
    variant="hero"
    eyebrow="Hyrox Sponsor"
    title="Auctions"
    subtitle="Bid for a sponsor spot on an athlete's body zone. A bid places a hold on your card, not a charge."
  />

  <AuctionFilters params={data.params} />

  <section aria-labelledby="auction-results-heading" class="flex flex-col gap-4">
    <h2 id="auction-results-heading" class="sr-only">Auctions</h2>

    {#if data.status === 'rate_limited'}
      <div role="alert" class={BANNER_WARN_CLASS}>Too many requests. Try again in a minute.</div>
    {:else if data.status === 'invalid'}
      <div role="alert" class="{BANNER_WARN_CLASS} flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>Those filters could not be understood.</span>
        <a class={LINK_CLASS} href="/auctions">Reset filters</a>
      </div>
    {:else if data.status === 'unavailable'}
      <div role="alert" class="{BANNER_DANGER_CLASS} flex flex-wrap items-center gap-x-3 gap-y-1">
        <span>Auctions are unavailable right now.</span>
        <a class={LINK_CLASS} href={auctionListHref(data.params)}>Try again</a>
      </div>
    {:else if items.length === 0}
      <div role="status" class="flex flex-col gap-2 border-y border-line py-8 text-center">
        <p class="font-bold text-ink">No auctions match</p>
        <p class="text-sm text-ink-soft">Try another status or zone.</p>
        <p><a class={LINK_CLASS} href="/auctions">Clear filters</a></p>
      </div>
    {:else}
      <ul class="grid gap-3 sm:grid-cols-2">
        {#each items as auction (auction.id)}
          <AuctionCard {auction} />
        {/each}
      </ul>
    {/if}

    {#if data.status === 'ok' && (nextCursor != null || data.params.cursor != null)}
      <nav aria-label="Pagination" class="flex flex-wrap items-center gap-3">
        {#if data.params.cursor != null}
          <a
            class="{SECONDARY_BUTTON_CLASS} inline-flex min-h-11 items-center"
            href={auctionListHref({ ...data.params, cursor: undefined })}>Back to first page</a
          >
        {/if}
        {#if nextCursor != null}
          <a
            class="{PRIMARY_BUTTON_CLASS} inline-flex min-h-11 items-center"
            href={auctionListHref({ ...data.params, cursor: nextCursor })}>Load more</a
          >
        {/if}
      </nav>
    {/if}
  </section>

  <p class="text-sm"><a class={LINK_CLASS} href="/results">Race results</a></p>
</div>
