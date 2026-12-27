<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import { clockOffsetMs, remainingMs } from '../../../lib/auctions/auction-clock.ts';
  import { derivePhase } from '../../../lib/auctions/auction-phase.ts';
  import AuctionStatusBanner from '../../../lib/auctions/AuctionStatusBanner.svelte';
  import AuctionSummary from '../../../lib/auctions/AuctionSummary.svelte';
  import BidHistory from '../../../lib/auctions/BidHistory.svelte';
  import Countdown from '../../../lib/auctions/Countdown.svelte';
  import { formatCents } from '../../../lib/auctions/format-cents.ts';
  import Breadcrumbs from '../../../lib/shell/Breadcrumbs.svelte';
  import { EYEBROW_CLASS, HERO_CLASS } from '../../../lib/ui/ui-classes.ts';

  let { data } = $props();

  const detail = $derived(data);
  const offsetMs = $derived(clockOffsetMs(detail.serverNow, Date.now(), 0));
  const phase = $derived(derivePhase(detail.status, remainingMs(detail.closeAt, Date.now(), offsetMs)));
  const zoneLabel = $derived(BODY_ZONE_LABELS[detail.zone as BodyZone] ?? detail.zone);
  const title = $derived(`${zoneLabel} - ${detail.athlete.displayName}`);
  const countdownTarget = $derived(phase === 'scheduled' ? detail.openAt : detail.closeAt);
  const countdownLabel = $derived(phase === 'scheduled' ? 'Opens in' : 'Closes in');
</script>

<svelte:head>
  <title>{title} | Auction</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">
  <Breadcrumbs items={[{ label: 'Auctions', href: '/auctions' }, { label: detail.athlete.displayName }]} />

  <header class="{HERO_CLASS} flex flex-col gap-4">
    <div class="flex flex-col gap-1">
      <p class={EYEBROW_CLASS}>{detail.race.name}</p>
      <h1 class="text-2xl font-black tracking-tight uppercase">{title}</h1>
    </div>
    <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
      {#if phase !== 'closed'}
        <Countdown targetIso={countdownTarget} {offsetMs} label={countdownLabel} />
      {/if}
      <div class="flex flex-col gap-1">
        <span class="text-xs font-bold tracking-wide uppercase">
          {phase === 'closed' ? 'Final price' : 'High bid'}
        </span>
        <span class="text-4xl leading-none font-black tabular-nums sm:text-5xl">
          {detail.currentBidCents == null ? formatCents(detail.floorPriceCents) : formatCents(detail.currentBidCents)}
        </span>
        {#if detail.currentBidCents == null}
          <span class="text-sm text-white/80">Floor price, no bids yet</span>
        {/if}
      </div>
    </div>
  </header>

  <AuctionStatusBanner {phase} auction={detail} />

  <div class="grid gap-4 md:grid-cols-[2fr_1fr]">
    <div class="flex flex-col gap-4">
      <AuctionSummary auction={detail} {phase} />
      <BidHistory bids={detail.bids} truncated={detail.bidsTruncated} />
    </div>
  </div>
</div>
