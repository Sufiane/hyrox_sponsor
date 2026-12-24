<script lang="ts">
  import { createBidderApi } from '../../../lib/bidder/bidder-api.ts';
  import { createBidderTokenStore } from '../../../lib/bidder/bidder-token-store.ts';
  import GuestCardCapture from '../../../lib/bidder/GuestCardCapture.svelte';
  import { createStripeLoader } from '../../../lib/bidder/stripe-loader.ts';
  import { EYEBROW_CLASS, HERO_CLASS } from '../../../lib/ui/ui-classes.ts';

  const api = createBidderApi(import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:3000', fetch);
  const storage = typeof sessionStorage === 'undefined' ? null : sessionStorage;
  const tokenStore = createBidderTokenStore(storage, () => Date.now());
  const stripeLoader = createStripeLoader(import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY);
</script>

<svelte:head>
  <title>Card capture (dev)</title>
</svelte:head>

<main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Dev harness</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Guest card capture</h1>
    <p class="text-sm text-white/80">Dev harness. Does not gate bidding.</p>
  </header>

  <GuestCardCapture {api} {stripeLoader} {tokenStore} />
</main>
