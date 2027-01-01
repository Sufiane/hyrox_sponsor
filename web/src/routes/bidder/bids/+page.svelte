<script lang="ts">
  import type { BidderBidListJson } from '@hyrox-sponsor/shared/bidder-portal';
  import { onMount } from 'svelte';
  import { createBrowserBidderSession } from '../../../lib/bidder/bidder-session.ts';
  import BidderGate from '../../../lib/bidder-portal/BidderGate.svelte';
  import { createBidderPortalApi } from '../../../lib/bidder-portal/bidder-portal-api.ts';
  import { loadPortalState } from '../../../lib/bidder-portal/bidder-portal-state.ts';
  import type { PortalState } from '../../../lib/bidder-portal/bidder-portal-state.ts';
  import BidRow from '../../../lib/bidder-portal/BidRow.svelte';
  import {
    BANNER_WARN_CLASS,
    EYEBROW_CLASS,
    HERO_CLASS,
    LINK_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../../../lib/ui/ui-classes.ts';

  const session = createBrowserBidderSession();
  const portal = createBidderPortalApi(session.baseUrl, fetch);

  let state = $state<PortalState<BidderBidListJson>>({ kind: 'loading' });
  let requestId = 0;

  async function load(): Promise<void> {
    requestId += 1;

    const current = requestId;

    state = { kind: 'loading' };

    const next = await loadPortalState(session.tokenStore, (token) => portal.listBids(token));

    if (current === requestId) {
      state = next;
    }
  }

  onMount(() => {
    void load();
  });
</script>

<svelte:head>
  <title>My bids</title>
  <meta name="robots" content="noindex" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Guest bidder</p>
    <h1 class="text-2xl font-black tracking-tight uppercase">My bids</h1>
  </header>

  <BidderGate {state} recoveryApi={session.api} onretry={() => void load()}>
    {#if state.kind === 'ready'}
      {#if state.value.items.length === 0}
        <section class="flex flex-col items-start gap-3" aria-labelledby="empty-heading">
          <h2 id="empty-heading" class="text-lg font-black tracking-tight uppercase">No bids yet</h2>
          <p class="text-sm text-ink-soft">Bids you place on this device or after signing in show up here.</p>
          <a class="inline-flex min-h-11 items-center font-medium {LINK_CLASS}" href="/auctions">Browse auctions</a>
        </section>
      {:else}
        <div class="flex justify-end">
          <button class="{SECONDARY_BUTTON_CLASS} min-h-11" type="button" onclick={() => void load()}>Refresh</button>
        </div>
        <ul class="flex flex-col gap-3">
          {#each state.value.items as item (item.auctionId)}
            <li><BidRow {item} /></li>
          {/each}
        </ul>
        {#if state.value.truncated}
          <p class={BANNER_WARN_CLASS}>Showing your 100 most recent auctions.</p>
        {/if}
      {/if}
    {/if}
  </BidderGate>

  <footer class="border-t border-line pt-4">
    <a class="inline-flex min-h-11 items-center text-sm {LINK_CLASS}" href="/bidder/privacy">Privacy and your data</a>
  </footer>
</div>
