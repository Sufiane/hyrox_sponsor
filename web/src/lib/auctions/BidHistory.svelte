<script lang="ts">
  import type { PublicBidHistoryItemJson } from '@hyrox-sponsor/shared/public-auction';
  import {
    BADGE_BASE_CLASS,
    BADGE_NEUTRAL_CLASS,
    BADGE_SUCCESS_CLASS,
    CARD_CLASS,
    HINT_CLASS,
  } from '../ui/ui-classes.ts';
  import { formatCents } from './format-cents.ts';

  interface Props {
    bids: PublicBidHistoryItemJson[];
    truncated: boolean;
    ownMatch?: (bid: PublicBidHistoryItemJson) => boolean;
  }

  let { bids, truncated, ownMatch = () => false }: Props = $props();

  function placedTime(iso: string): string {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'UTC',
    }).format(new Date(iso));
  }
</script>

<section aria-labelledby="history-heading" class="{CARD_CLASS} flex flex-col gap-3">
  <h2 id="history-heading" class="text-lg font-black tracking-tight uppercase">Bid history</h2>

  {#if bids.length === 0}
    <p class="text-sm text-ink-soft">No bids yet</p>
  {:else}
    <ol class="flex flex-col divide-y divide-line">
      {#each bids as bid (`${bid.placedAt}-${bid.amountCents}-${bid.bidderLabel}`)}
        <li class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
          <span class="flex flex-wrap items-center gap-2">
            <span class="text-lg font-black">{formatCents(bid.amountCents)}</span>
            <span class="text-sm">{bid.bidderLabel}</span>
            {#if bid.leading}
              <span class="{BADGE_BASE_CLASS} {BADGE_SUCCESS_CLASS}">Leading</span>
            {/if}
            {#if ownMatch(bid)}
              <span class="{BADGE_BASE_CLASS} {BADGE_NEUTRAL_CLASS}">You</span>
            {/if}
          </span>
          <span class={HINT_CLASS}>{placedTime(bid.placedAt)} UTC</span>
        </li>
      {/each}
    </ol>
  {/if}

  {#if truncated}
    <p class={HINT_CLASS}>Showing the {bids.length} most recent bids.</p>
  {/if}
</section>
