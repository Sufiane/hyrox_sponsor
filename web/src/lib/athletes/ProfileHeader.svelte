<script lang="ts">
  import TrustBadge from '../trust/TrustBadge.svelte';
  import type { TrustBand } from '../trust/trust-api.ts';

  interface Props {
    displayName: string;
    score: number;
    band: TrustBand;
  }

  let { displayName, score, band }: Props = $props();
</script>

<header class="flex flex-col gap-3">
  <h1 class="text-lg font-semibold">{displayName}</h1>
  <TrustBadge {score} {band} />
</header>
