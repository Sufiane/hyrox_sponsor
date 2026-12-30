<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { BidderAuctionDetailJson } from '@hyrox-sponsor/shared/bidder-portal';
  import { onMount } from 'svelte';
  import { createBrowserBidderSession } from '../../../../lib/bidder/bidder-session.ts';
  import AuctionResultSummary from '../../../../lib/bidder-portal/AuctionResultSummary.svelte';
  import BidderGate from '../../../../lib/bidder-portal/BidderGate.svelte';
  import { createBidderPortalApi } from '../../../../lib/bidder-portal/bidder-portal-api.ts';
  import { loadPortalState } from '../../../../lib/bidder-portal/bidder-portal-state.ts';
  import type { PortalState } from '../../../../lib/bidder-portal/bidder-portal-state.ts';
  import { createDisputeApi } from '../../../../lib/bidder-portal/dispute-api.ts';
  import DisputeSection from '../../../../lib/bidder-portal/DisputeSection.svelte';
  import ProofStatus from '../../../../lib/bidder-portal/ProofStatus.svelte';
  import Breadcrumbs from '../../../../lib/shell/Breadcrumbs.svelte';
  import { EYEBROW_CLASS, HERO_CLASS, LINK_CLASS } from '../../../../lib/ui/ui-classes.ts';

  let { data } = $props();

  const session = createBrowserBidderSession();
  const portal = createBidderPortalApi(session.baseUrl, fetch);
  const disputes = createDisputeApi(session.baseUrl, fetch);

  let state = $state<PortalState<BidderAuctionDetailJson>>({ kind: 'loading' });
  let requestId = 0;

  const detail = $derived(state.kind === 'ready' ? state.value : null);
  const zoneLabel = $derived(detail == null ? 'Auction' : (BODY_ZONE_LABELS[detail.zone as BodyZone] ?? detail.zone));

  const proof = $derived(
    detail != null && (detail.standing === 'won' || detail.standing === 'refunded') ? detail.proof : null,
  );
  const showDispute = $derived(
    detail != null &&
      (detail.dispute != null || (proof != null && !(proof.state === 'none' && detail.standing === 'refunded'))),
  );

  async function load(showLoading: boolean): Promise<boolean> {
    requestId += 1;

    const current = requestId;

    if (showLoading) {
      state = { kind: 'loading' };
    }

    const next = await loadPortalState(session.tokenStore, (token) => portal.getAuction(data.auctionId, token));

    if (current !== requestId) {
      return true;
    }

    if (!showLoading && next.kind === 'error') {
      return false;
    }

    state = next;

    return next.kind !== 'error';
  }

  function raise(reason: string): ReturnType<typeof disputes.raiseDispute> {
    return disputes.raiseDispute(data.auctionId, reason, session.tokenStore.get());
  }

  function signOut(): void {
    session.tokenStore.clear();
    state = { kind: 'signed_out', expired: true };
  }

  onMount(() => {
    void load(true);
  });
</script>

<svelte:head>
  <title>{zoneLabel} | My bids</title>
  <meta name="robots" content="noindex" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">
  <Breadcrumbs items={[{ label: 'My bids', href: '/bidder/bids' }, { label: zoneLabel }]} />

  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>{detail?.race.name ?? 'Guest bidder'}</p>
    <h1 class="text-2xl font-black tracking-tight uppercase">
      {detail == null ? 'Bid result' : `${zoneLabel} - ${detail.athlete.displayName}`}
    </h1>
  </header>

  <BidderGate {state} recoveryApi={session.api} onretry={() => void load(true)}>
    {#snippet notFound()}
      <section class="flex flex-col items-start gap-3" aria-labelledby="not-found-heading">
        <h2 id="not-found-heading" class="text-lg font-black tracking-tight uppercase">Auction not found</h2>
        <p class="text-sm text-ink-soft">We could not find that auction among your bids.</p>
        <a class="inline-flex min-h-11 items-center font-medium {LINK_CLASS}" href="/bidder/bids">Back to my bids</a>
      </section>
    {/snippet}

    {#if detail != null}
      <AuctionResultSummary {detail} />
      {#if proof != null}
        <ProofStatus {proof} standing={detail.standing} />
      {/if}
      {#if showDispute}
        <DisputeSection
          dispute={detail.dispute}
          canRaiseDispute={detail.canRaiseDispute}
          {raise}
          onraised={() => load(false)}
          onrefresh={() => load(false)}
          onsignedout={signOut}
        />
      {/if}
    {/if}
  </BidderGate>
</div>
