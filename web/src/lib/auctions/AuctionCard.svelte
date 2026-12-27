<script lang="ts">
  import type { PublicAuctionSummaryJson } from '@hyrox-sponsor/shared/public-auction';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { divisionLabel } from '../results/division-label.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';
  import { CARD_BOLD_CLASS, FOCUS_RING_CLASS } from '../ui/ui-classes.ts';
  import { auctionStatusBadgeClass, auctionStatusLabel, formatAuctionTime } from './auction-status.ts';
  import { formatCents } from './format-cents.ts';

  interface Props {
    auction: PublicAuctionSummaryJson;
  }

  let { auction }: Props = $props();

  const zoneLabel = $derived(BODY_ZONE_LABELS[auction.zone as BodyZone] ?? auction.zone);
  const timeText = $derived(
    auction.status === 'SCHEDULED'
      ? `Opens ${formatAuctionTime(auction.openAt, auction.race.timezone)}`
      : `${auction.status === 'OPEN' ? 'Closes' : 'Closed'} ${formatAuctionTime(auction.closeAt, auction.race.timezone)}`,
  );
</script>

<li>
  <a
    class="{CARD_BOLD_CLASS} flex min-h-11 flex-col gap-3 hover:bg-surface-muted {FOCUS_RING_CLASS}"
    href={`/auctions/${encodeURIComponent(auction.id)}`}
  >
    <span class="flex items-start justify-between gap-3">
      <span class="text-lg font-black tracking-tight uppercase">{zoneLabel}</span>
      <span class={auctionStatusBadgeClass(auction.status)}>{auctionStatusLabel(auction.status)}</span>
    </span>
    <span class="flex flex-col text-sm">
      <span class="font-bold">{auction.athlete.displayName}</span>
      <span class="text-ink-soft">
        {auction.race.name} · {divisionLabel(auction.race.division)} · {formatRaceDate(
          auction.race.date,
          auction.race.timezone,
        )}
      </span>
    </span>
    <span class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      {#if auction.currentBidCents != null}
        <span class="text-xl font-black">{formatCents(auction.currentBidCents)}</span>
      {:else}
        <span class="text-sm font-medium">No bids, from {formatCents(auction.floorPriceCents)}</span>
      {/if}
      <span class="text-sm text-ink-soft">{timeText}</span>
    </span>
  </a>
</li>
