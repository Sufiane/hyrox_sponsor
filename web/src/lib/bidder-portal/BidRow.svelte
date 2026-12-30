<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { BidderBidItemJson } from '@hyrox-sponsor/shared/bidder-portal';
  import { formatCents } from '../auctions/format-cents.ts';
  import { CARD_BOLD_CLASS, FOCUS_RING_CLASS } from '../ui/ui-classes.ts';
  import { formatPortalDate } from './format-portal-date.ts';
  import { disputeCopy, proofCopy, standingCopy } from './standing-copy.ts';

  interface Props {
    item: BidderBidItemJson;
  }

  let { item }: Props = $props();

  const zoneLabel = $derived(BODY_ZONE_LABELS[item.zone as BodyZone] ?? item.zone);
  const standing = $derived(standingCopy(item.standing));
  const proof = $derived(
    item.proofState == null || (item.proofState === 'none' && item.standing === 'refunded')
      ? null
      : proofCopy(item.proofState),
  );
  const dispute = $derived(item.disputeState == null ? null : disputeCopy(item.disputeState));
</script>

<a
  class="{CARD_BOLD_CLASS} flex min-h-11 flex-col gap-3 hover:bg-surface-muted {FOCUS_RING_CLASS}"
  href={`/bidder/bids/${encodeURIComponent(item.auctionId)}`}
>
  <span class="flex items-start justify-between gap-3">
    <span class="text-lg font-black tracking-tight uppercase">{zoneLabel}</span>
    <span class={standing.badgeClass}>{standing.label}</span>
  </span>
  <span class="flex flex-col text-sm">
    <span class="font-bold">{item.athlete.displayName}</span>
    <span class="text-ink-soft">{item.race.name} · {formatPortalDate(item.race.date)}</span>
  </span>
  <span class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
    <span class="text-xl font-black tabular-nums">{formatCents(item.myBidCents)}</span>
    <span class="text-sm text-ink-soft">
      Your bid{#if item.currentBidCents != null}, current {formatCents(item.currentBidCents)}{/if}
    </span>
  </span>
  {#if proof != null || dispute != null}
    <span class="flex flex-wrap gap-2">
      {#if proof != null}
        <span class={proof.badgeClass}>{proof.label}</span>
      {/if}
      {#if dispute != null}
        <span class={dispute.badgeClass}>{dispute.label}</span>
      {/if}
    </span>
  {/if}
</a>
