<script lang="ts">
  import { goto } from '$app/navigation';
  import QuickSearch from '../lib/athlete-search/QuickSearch.svelte';
  import { authedConnectApi } from '../lib/connect/authed-connect-api.ts';
  import PayoutGateBanner from '../lib/connect/PayoutGateBanner.svelte';
  import LogoutButton from '../lib/auth/LogoutButton.svelte';
  import { session } from '../lib/auth/session.svelte.ts';
  import {
    CARD_CLASS,
    EYEBROW_CLASS,
    HERO_CLASS,
    LINK_CLASS,
    PRIMARY_BUTTON_ON_DARK_CLASS,
  } from '../lib/ui/ui-classes.ts';

  const connectApi = authedConnectApi();
</script>

<main class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">
  {#if session.status === 'authenticated'}
    <header class="{HERO_CLASS} flex flex-col gap-3">
      <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
      <h1 class="text-2xl font-black tracking-tight uppercase">
        {session.athlete == null ? 'Welcome' : `Welcome, ${session.athlete.name}`}
      </h1>
    </header>
    <PayoutGateBanner api={connectApi} context="home" />
    <QuickSearch />
    <div>
      <LogoutButton {session} onloggedout={() => void goto('/')} />
    </div>
    <nav aria-label="Account" class="grid gap-2 sm:grid-cols-2">
      <a class={CARD_CLASS} href="/athletes">Find athletes</a>
      <a class={CARD_CLASS} href="/results">Race results</a>
      <a class={CARD_CLASS} href="/account/profile">Profile</a>
      <a class={CARD_CLASS} href="/account/entries">My race entries</a>
      <a class={CARD_CLASS} href="/account/payouts">Payouts</a>
      <a class={CARD_CLASS} href="/account/proofs">Sponsorship proof</a>
      <a class={CARD_CLASS} href="/account/floor-prices">Floor prices</a>
    </nav>
  {:else if session.status === 'anonymous'}
    <header class="{HERO_CLASS} flex flex-col gap-4">
      <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
      <h1 class="text-3xl font-black tracking-tight uppercase">Race results &amp; sponsorship</h1>
      <p class="flex flex-wrap items-center gap-3">
        <a class={PRIMARY_BUTTON_ON_DARK_CLASS} href="/login">Sign in</a>
        <a class={`text-sm font-bold text-volt ${LINK_CLASS}`} href="/signup">Create account</a>
      </p>
      <QuickSearch />
    </header>
    <p class="flex flex-wrap gap-x-6 gap-y-2">
      <a class={LINK_CLASS} href="/athletes">Find athletes</a>
      <a class={LINK_CLASS} href="/results">Race results</a>
    </p>
  {:else}
    <p role="status" class="text-sm text-ink-soft">Checking session...</p>
  {/if}
</main>
