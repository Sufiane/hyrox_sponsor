<script lang="ts">
  import type { PublicAuctionSummaryJson } from '@hyrox-sponsor/shared/public-auction';
  import { BANNER_SUCCESS_CLASS, BANNER_WARN_CLASS, CARD_CLASS } from '../ui/ui-classes.ts';
  import type { AuctionPhase } from './auction-phase.ts';
  import { formatAuctionTime } from './auction-status.ts';
  import { formatCents } from './format-cents.ts';
  import { leadingNotice, outbidNotice } from './hold-copy.ts';
  import type { BidStanding } from './own-bid-memory.ts';

  interface Props {
    phase: AuctionPhase;
    auction: PublicAuctionSummaryJson;
    standing?: BidStanding;
    ownAmountCents?: number | null;
    reconnecting?: boolean;
  }

  let { phase, auction, standing = 'none', ownAmountCents = null, reconnecting = false }: Props = $props();

  const message = $derived.by(() => {
    if (phase === 'scheduled') {
      return `Bidding opens ${formatAuctionTime(auction.openAt, auction.race.timezone)}.`;
    }

    if (phase === 'closing') {
      return 'Closing. Waiting for the final result.';
    }

    if (phase === 'closed') {
      return auction.currentBidCents == null
        ? 'This auction ended with no bids.'
        : `Auction closed. Final price ${formatCents(auction.currentBidCents)}.`;
    }

    if (standing === 'leading' && (ownAmountCents ?? auction.currentBidCents) != null) {
      return leadingNotice(Math.max(ownAmountCents ?? 0, auction.currentBidCents ?? 0));
    }

    if (standing === 'outbid' && ownAmountCents != null) {
      return outbidNotice(ownAmountCents);
    }

    return 'Bidding is open.';
  });
  const bannerClass = $derived(
    standing === 'leading' ? BANNER_SUCCESS_CLASS : standing === 'outbid' ? BANNER_WARN_CLASS : CARD_CLASS,
  );
</script>

<div role="status" class="flex flex-col gap-2">
  <p class="{bannerClass} font-medium">{message}</p>
  {#if reconnecting}
    <p class={BANNER_WARN_CLASS}>Reconnecting. Showing the last known state.</p>
  {/if}
</div>
