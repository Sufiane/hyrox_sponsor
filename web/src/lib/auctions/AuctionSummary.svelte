<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { PublicAuctionSummaryJson } from '@hyrox-sponsor/shared/public-auction';
  import { divisionLabel } from '../results/division-label.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { BADGE_BASE_CLASS, BADGE_WARN_CLASS, CARD_CLASS, LINK_CLASS } from '../ui/ui-classes.ts';
  import type { AuctionPhase } from './auction-phase.ts';
  import { auctionStatusBadgeClass, auctionStatusLabel } from './auction-status.ts';
  import { formatCents } from './format-cents.ts';

  interface Props {
    auction: PublicAuctionSummaryJson;
    phase: AuctionPhase;
  }

  let { auction, phase }: Props = $props();

  const zoneLabel = $derived(BODY_ZONE_LABELS[auction.zone as BodyZone] ?? auction.zone);
  const closing = $derived(phase === 'closing');
</script>

<section aria-labelledby="summary-heading" class="{CARD_CLASS} flex flex-col gap-3">
  <div class="flex items-start justify-between gap-3">
    <h2 id="summary-heading" class="text-lg font-black tracking-tight uppercase">{zoneLabel}</h2>
    <span class={closing ? `${BADGE_BASE_CLASS} ${BADGE_WARN_CLASS}` : auctionStatusBadgeClass(auction.status)}>
      {closing ? 'Closing' : auctionStatusLabel(auction.status)}
    </span>
  </div>

  <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
    <div class="col-span-2 flex flex-col">
      <dt class="text-ink-soft">Athlete</dt>
      <dd class="font-bold">
        <a
          class="inline-flex min-h-11 items-center {LINK_CLASS}"
          href={`/athletes/${encodeURIComponent(auction.athlete.id)}`}
        >
          {auction.athlete.displayName}
        </a>
      </dd>
    </div>
    <div class="col-span-2 flex flex-col">
      <dt class="text-ink-soft">Race</dt>
      <dd class="font-medium">
        {auction.race.name}, {auction.race.location} · {divisionLabel(auction.race.division)} ·
        {formatRaceDate(auction.race.date, auction.race.timezone)}
      </dd>
    </div>
    <div class="flex flex-col">
      <dt class="text-ink-soft">{auction.currentBidCents == null ? 'Bids' : 'High bid'}</dt>
      <dd class="text-lg font-black">
        {#if auction.currentBidCents != null}
          {formatCents(auction.currentBidCents)}
        {:else}
          No bids yet, floor {formatCents(auction.floorPriceCents)}
        {/if}
      </dd>
    </div>
    <div class="flex flex-col">
      <dt class="text-ink-soft">Bid count</dt>
      <dd class="text-lg font-black">{auction.bidCount}</dd>
    </div>
    {#if auction.minNextBidCents != null}
      <div class="col-span-2 flex flex-col">
        <dt class="text-ink-soft">Minimum next bid</dt>
        <dd class="font-bold">{formatCents(auction.minNextBidCents)}</dd>
      </div>
    {/if}
  </dl>
</section>
