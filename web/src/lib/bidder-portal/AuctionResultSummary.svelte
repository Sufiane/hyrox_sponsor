<script lang="ts">
  import type { BidderAuctionDetailJson } from '@hyrox-sponsor/shared/bidder-portal';
  import { formatCents } from '../auctions/format-cents.ts';
  import { CARD_CLASS, LINK_CLASS } from '../ui/ui-classes.ts';
  import { formatPortalDateTime } from './format-portal-date.ts';
  import { standingCopy } from './standing-copy.ts';

  interface Props {
    detail: BidderAuctionDetailJson;
  }

  let { detail }: Props = $props();

  const copy = $derived(standingCopy(detail.standing));
</script>

<section aria-labelledby="result-heading" class="{CARD_CLASS} flex flex-col gap-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 id="result-heading" class="text-lg font-black tracking-tight uppercase">Your result</h2>
    <span class={copy.badgeClass}>{copy.label}</span>
  </div>
  <p class="text-sm">{copy.hint}</p>
  <p class="text-sm text-ink-soft">
    {detail.currentBidCents == null ? 'No current price.' : `Current price ${formatCents(detail.currentBidCents)}.`}
    {detail.auctionStatus === 'CLOSED' ? 'Closed' : 'Closes'}
    {formatPortalDateTime(detail.closeAt)}.
  </p>

  {#if detail.myBids.length > 0}
    <div class="flex flex-col gap-1">
      <h3 class="text-sm font-medium">Your bids</h3>
      <ol class="flex flex-col divide-y divide-line">
        {#each detail.myBids as bid (`${bid.placedAt}-${bid.amountCents}`)}
          <li class="flex flex-wrap items-center justify-between gap-x-3 py-2 text-sm">
            <span class="font-bold tabular-nums">{formatCents(bid.amountCents)}</span>
            <span class="text-ink-soft">{formatPortalDateTime(bid.placedAt)}</span>
          </li>
        {/each}
      </ol>
    </div>
  {/if}

  <a
    class="inline-flex min-h-11 items-center self-start text-sm font-medium {LINK_CLASS}"
    href={`/auctions/${encodeURIComponent(detail.auctionId)}`}
  >
    View public auction page
  </a>
</section>
