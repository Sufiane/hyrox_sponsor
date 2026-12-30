<script lang="ts">
  import type { BidderApi } from '../bidder/bidder-api.ts';
  import BidderGate from './BidderGate.svelte';
  import type { PortalState } from './bidder-portal-state.ts';

  interface Props {
    state: PortalState<unknown>;
    recoveryApi: Pick<BidderApi, 'requestRecovery'>;
    onretry: () => void;
  }

  let { state, recoveryApi, onretry }: Props = $props();
</script>

<BidderGate {state} {recoveryApi} {onretry}>
  {#snippet notFound()}
    <p>missing content</p>
  {/snippet}
  <p>ready content</p>
</BidderGate>
