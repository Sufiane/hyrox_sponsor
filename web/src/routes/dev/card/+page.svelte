<script lang="ts">
  import { createBrowserBidderSession } from '../../../lib/bidder/bidder-session.ts';
  import GuestCardCapture from '../../../lib/bidder/GuestCardCapture.svelte';
  import { EYEBROW_CLASS, HERO_CLASS } from '../../../lib/ui/ui-classes.ts';

  const { api, tokenStore, stripeLoader } = createBrowserBidderSession();
</script>

<svelte:head>
  <title>Card capture (dev)</title>
</svelte:head>

<div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Dev harness</p>
    <h1 class="text-xl font-black tracking-tight uppercase">Guest card capture</h1>
    <p class="text-sm text-white/80">Dev harness. Does not gate bidding.</p>
  </header>

  <GuestCardCapture {api} {stripeLoader} {tokenStore} />
</div>
