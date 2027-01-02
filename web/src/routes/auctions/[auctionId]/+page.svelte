<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { PublicAuctionDetailJson } from '@hyrox-sponsor/shared/public-auction';
  import { onMount, tick } from 'svelte';
  import { createBrowserBidderSession } from '../../../lib/bidder/bidder-session.ts';
  import { clockOffsetMs, remainingMs } from '../../../lib/auctions/auction-clock.ts';
  import { derivePhase } from '../../../lib/auctions/auction-phase.ts';
  import { createAuctionPoller } from '../../../lib/auctions/auction-poller.ts';
  import type { AuctionPoller } from '../../../lib/auctions/auction-poller.ts';
  import AuctionStatusBanner from '../../../lib/auctions/AuctionStatusBanner.svelte';
  import AuctionSummary from '../../../lib/auctions/AuctionSummary.svelte';
  import { createBidApi } from '../../../lib/auctions/bid-api.ts';
  import type { PlaceBidResponse } from '../../../lib/auctions/bid-api.ts';
  import BidForm from '../../../lib/auctions/BidForm.svelte';
  import BidHistory from '../../../lib/auctions/BidHistory.svelte';
  import Countdown from '../../../lib/auctions/Countdown.svelte';
  import { formatCents } from '../../../lib/auctions/format-cents.ts';
  import { createOwnBidMemory, deriveBidStanding, isOwnHistoryBid } from '../../../lib/auctions/own-bid-memory.ts';
  import type { OwnBid } from '../../../lib/auctions/own-bid-memory.ts';
  import { browserPublicAuctionApi } from '../../../lib/auctions/public-auction-api.browser.ts';
  import { auctionDescription } from '../../../lib/auctions/auction-seo.ts';
  import Seo from '../../../lib/seo/Seo.svelte';
  import Breadcrumbs from '../../../lib/shell/Breadcrumbs.svelte';
  import { BANNER_DANGER_CLASS, EYEBROW_CLASS, HERO_CLASS, LINK_CLASS } from '../../../lib/ui/ui-classes.ts';

  const CLOCK_TICK_MS = 1000;

  let { data } = $props();

  const initialReceivedAtMs = Date.now();
  const session = createBrowserBidderSession();
  const memory = createOwnBidMemory(session.storage);
  const bidApi = createBidApi(session.baseUrl, fetch);

  let live = $state<PublicAuctionDetailJson | null>(null);
  let polledOffsetMs = $state<number | null>(null);
  let reconnecting = $state(false);
  let gone = $state(false);
  let nowMs = $state(Date.now());
  let closeNotice = $state('');
  let previousCloseAt: string | null = null;
  let previousAuctionId: string | null = null;
  let bidPlacedAtMs: number | null = null;
  let poller: AuctionPoller | null = null;
  let browserReady = $state(false);
  let ownBid = $state<OwnBid | null>(null);
  let hasSession = $state(false);

  const detail = $derived(live != null && live.id === data.id ? live : data);
  const offsetMs = $derived(polledOffsetMs ?? clockOffsetMs(data.serverNow, initialReceivedAtMs, 0));
  const phase = $derived(derivePhase(detail.status, remainingMs(detail.closeAt, nowMs, offsetMs)));
  const zoneLabel = $derived(BODY_ZONE_LABELS[detail.zone as BodyZone] ?? detail.zone);
  const title = $derived(`${zoneLabel} - ${detail.athlete.displayName}`);
  const description = $derived(
    auctionDescription(zoneLabel, detail.athlete.displayName, detail.race.name, detail.race.location),
  );
  const countdownTarget = $derived(phase === 'scheduled' ? detail.openAt : detail.closeAt);
  const countdownLabel = $derived(phase === 'scheduled' ? 'Opens in' : 'Closes in');
  const standing = $derived(deriveBidStanding(detail, ownBid));

  onMount(() => {
    browserReady = true;
    hasSession = session.tokenStore.get() != null;
  });

  $effect(() => {
    ownBid = browserReady ? memory.getBid(data.id) : null;
  });

  function handlePlaced(response: PlaceBidResponse): void {
    bidPlacedAtMs = Date.now();
    ownBid = { amountCents: response.amountCents, placedAt: response.placedAt };
    live = {
      ...detail,
      currentBidCents: response.amountCents,
      closeAt: response.closeAt,
      minNextBidCents: response.minimumNextBidCents,
    };
    void poller?.pollNow();
  }

  function handleReset(): void {
    ownBid = null;
  }

  function handleRefresh(): void {
    void poller?.pollNow();
  }

  $effect(() => {
    const handle = setInterval(() => {
      nowMs = Date.now();
    }, CLOCK_TICK_MS);

    return () => clearInterval(handle);
  });

  $effect(() => {
    const closeAt = detail.closeAt;

    if (previousAuctionId !== data.id) {
      previousAuctionId = data.id;
      previousCloseAt = null;
      closeNotice = '';
    }

    if (previousCloseAt != null && previousCloseAt !== closeAt && detail.status === 'OPEN') {
      closeNotice = '';
      void tick().then(() => {
        closeNotice = 'Closing time updated';
      });
    }

    previousCloseAt = closeAt;
  });

  $effect(() => {
    if (phase === 'closing') {
      void poller?.pollNow();
    }
  });

  $effect(() => {
    const auctionId = data.id;
    const api = browserPublicAuctionApi();
    const active = createAuctionPoller({
      get: () => api.get(auctionId),
      onUpdate: (next, meta) => {
        if (bidPlacedAtMs != null && meta.receivedAtMs - meta.roundTripMs < bidPlacedAtMs) {
          return;
        }

        live = next;
        polledOffsetMs = clockOffsetMs(next.serverNow, meta.receivedAtMs, meta.roundTripMs);
        reconnecting = false;
      },
      onError: (failure) => {
        if (failure.status === 404) {
          gone = true;
          reconnecting = false;

          return;
        }

        reconnecting = true;
      },
      getStatus: () => detail.status,
      isClosing: () => phase === 'closing',
      now: () => Date.now(),
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      isHidden: () => document.hidden,
    });
    const resume = (): void => active.onVisibilityOrOnline();

    live = null;
    polledOffsetMs = null;
    reconnecting = false;
    gone = false;
    poller = active;
    active.start();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);

    return () => {
      active.stop();
      poller = null;
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  });
</script>

<Seo title="{title} | Auction" {description} path={`/auctions/${encodeURIComponent(data.id)}`} />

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
          {formatCents(detail.currentBidCents ?? detail.floorPriceCents)}
        </span>
        {#if detail.currentBidCents == null}
          <span class="text-sm text-white/80">Floor price, no bids yet</span>
        {/if}
      </div>
    </div>
  </header>

  {#if gone}
    <p role="alert" class={BANNER_DANGER_CLASS}>This auction is no longer available.</p>
  {/if}

  <AuctionStatusBanner
    {phase}
    auction={detail}
    {standing}
    ownAmountCents={ownBid?.amountCents ?? null}
    {reconnecting}
  />
  <p role="status" class="sr-only">{closeNotice}</p>

  <div class="grid gap-4 md:grid-cols-[2fr_1fr] md:grid-rows-[auto_1fr]">
    <div class="md:col-start-1">
      <AuctionSummary auction={detail} {phase} />
    </div>
    <div class="md:sticky md:top-4 md:col-start-2 md:row-span-2 md:row-start-1 md:self-start">
      {#if gone}
        <p class="text-sm text-ink-soft">Bidding is no longer available for this auction.</p>
      {:else if browserReady}
        <BidForm
          auction={detail}
          {phase}
          {standing}
          {bidApi}
          {session}
          {memory}
          onplaced={handlePlaced}
          onrefresh={handleRefresh}
          onreset={handleReset}
        />
        {#if hasSession}
          <a class="mt-2 inline-flex min-h-11 items-center text-sm font-medium {LINK_CLASS}" href="/bidder/bids">
            View my bids
          </a>
        {/if}
      {:else}
        <section aria-labelledby="bid-heading" class="border-2 border-ink bg-surface p-4 shadow-hard">
          <h2 id="bid-heading" class="text-lg font-black tracking-tight uppercase">Place a bid</h2>
          <noscript><p class="text-sm">Bidding needs JavaScript. Enable it to place a bid.</p></noscript>
          <p class="text-sm text-ink-soft">Loading the bid form…</p>
        </section>
      {/if}
    </div>
    <div class="md:col-start-1 md:self-start">
      <BidHistory
        bids={detail.bids}
        truncated={detail.bidsTruncated}
        ownMatch={(bid) => isOwnHistoryBid(bid, ownBid)}
      />
    </div>
  </div>
</div>
