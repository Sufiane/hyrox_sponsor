<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { createAuthedFetch } from '../../../lib/auth/authed-fetch.ts';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import BodyZoneSpotlight from '../../../lib/body-zones/BodyZoneSpotlight.svelte';
  import { createFloorPriceApi } from '../../../lib/floor-price/floor-price-api.ts';
  import type { FloorPriceView } from '../../../lib/floor-price/floor-price-api.ts';
  import ZoneFloorPricePanel from '../../../lib/floor-price/ZoneFloorPricePanel.svelte';
  import { loadEntryContext } from '../../../lib/entries/entry-context.ts';
  import EntryContextBanner from '../../../lib/entries/EntryContextBanner.svelte';
  import { authedResultSubmitApi } from '../../../lib/results/authed-results-api.ts';
  import type { OwnEntry } from '../../../lib/results/results-types.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';

  let selected = $state<BodyZone | null>(null);
  let prices = $state<FloorPriceView[]>([]);
  let loadFailed = $state(false);
  let contextEntry = $state<OwnEntry | null>(null);

  const entryId = $derived(page.url.searchParams.get('entry'));
  const entriesApi = authedResultSubmitApi();

  const api = createFloorPriceApi({
    baseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000',
    fetchImpl: createAuthedFetch({ session }),
  });

  async function loadPrices(): Promise<void> {
    loadFailed = false;

    try {
      prices = await api.getFloorPrices();
    } catch {
      prices = [];
      loadFailed = true;
    }
  }

  async function savePrice(zone: BodyZone, floorPriceCents: number): Promise<void> {
    const saved = await api.saveFloorPrice(zone, floorPriceCents);

    prices = prices.some((price) => price.zone === zone)
      ? prices.map((price) => (price.zone === zone ? saved : price))
      : [...prices, saved];
  }

  $effect(() => {
    if (session.status === 'authenticated') {
      void loadPrices();
    }
  });

  $effect(() => {
    const requested = entryId;

    if (session.status !== 'authenticated') {
      return;
    }

    contextEntry = null;

    void loadEntryContext(entriesApi, requested).then((found) => {
      if (requested === entryId) {
        contextEntry = found;
      }
    });
  });
</script>

<svelte:head>
  <title>Floor prices</title>
</svelte:head>

<AuthGate {session} {goto}>
  <div class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink">
    <PageHeader
      eyebrow="Your account"
      title="Floor prices"
      subtitle="Set the minimum bid for each body zone. Floors apply to new auctions only; auctions already scheduled keep their price."
    />

    {#if contextEntry != null}
      <EntryContextBanner entry={contextEntry} />
    {/if}

    <div class="flex flex-col gap-8 md:flex-row md:items-start">
      <section class="flex-1" aria-label="Choose a zone">
        <BodyZoneSpotlight bind:selected />
      </section>

      <section class="flex w-full flex-col gap-4 md:w-80" aria-label="Zone floor price">
        {#if loadFailed}
          <p role="alert" class="text-sm text-danger">Could not load prices. Try again.</p>
        {/if}

        <ZoneFloorPricePanel {selected} {prices} onsave={savePrice} />
      </section>
    </div>
  </div>
</AuthGate>
