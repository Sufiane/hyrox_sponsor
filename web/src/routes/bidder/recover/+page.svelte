<script lang="ts">
  import { page } from '$app/state';
  import { createBidderApi } from '../../../lib/bidder/bidder-api.ts';
  import BidderRecoverPanel from '../../../lib/bidder/BidderRecoverPanel.svelte';
  import { createBidderTokenStore } from '../../../lib/bidder/bidder-token-store.ts';
  import { EYEBROW_CLASS, HERO_CLASS } from '../../../lib/ui/ui-classes.ts';

  const api = createBidderApi(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000', fetch);
  const storage = typeof sessionStorage === 'undefined' ? null : sessionStorage;
  const tokenStore = createBidderTokenStore(storage, () => Date.now());
  const token = page.url.searchParams.get('token');
</script>

<svelte:head>
  <title>Sign in</title>
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Guest bidder</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Sign in on this device</h1>
  </header>
  <BidderRecoverPanel {api} {tokenStore} {token} />
</main>
