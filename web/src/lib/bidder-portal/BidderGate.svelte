<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { BidderApi } from '../bidder/bidder-api.ts';
  import {
    BANNER_DANGER_CLASS,
    CARD_CLASS,
    LINK_CLASS,
    PAGE_SUB_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import type { PortalState } from './bidder-portal-state.ts';
  import RecoveryRequestForm from './RecoveryRequestForm.svelte';

  interface Props {
    state: PortalState<unknown>;
    recoveryApi: Pick<BidderApi, 'requestRecovery'>;
    onretry: () => void;
    children: Snippet;
    notFound?: Snippet;
  }

  let { state, recoveryApi, onretry, children, notFound }: Props = $props();
</script>

{#if state.kind === 'loading'}
  <div aria-busy="true" class="flex flex-col gap-3">
    <span class="sr-only" role="status">Loading</span>
    {#each [0, 1, 2] as row (row)}
      <div class="{CARD_CLASS} h-24 animate-pulse bg-surface-muted motion-reduce:animate-none"></div>
    {/each}
  </div>
{:else if state.kind === 'signed_out'}
  <section class="{CARD_CLASS} flex flex-col gap-4" aria-labelledby="signed-out-heading">
    <div class="flex flex-col gap-1">
      <h2 id="signed-out-heading" class="text-lg font-black tracking-tight uppercase">
        {state.expired ? 'Your session expired' : 'Sign in to see your bids'}
      </h2>
      <p class={PAGE_SUB_CLASS}>
        Bidding does not need an account. Get a sign-in link by email to see your bids on this device.
      </p>
    </div>
    <RecoveryRequestForm api={recoveryApi} />
    <p class="text-sm">
      Have not bid yet? <a class={LINK_CLASS} href="/auctions">Browse auctions</a>
    </p>
  </section>
{:else if state.kind === 'error'}
  <div class="flex flex-col items-start gap-3">
    <p role="alert" class={BANNER_DANGER_CLASS}>{state.message}</p>
    <button class="{SECONDARY_BUTTON_CLASS} min-h-11" type="button" onclick={onretry}>Try again</button>
  </div>
{:else if state.kind === 'not_found'}
  {#if notFound != null}
    {@render notFound()}
  {:else}
    <p role="alert" class={BANNER_DANGER_CLASS}>We could not find that page.</p>
  {/if}
{:else}
  {@render children()}
{/if}
