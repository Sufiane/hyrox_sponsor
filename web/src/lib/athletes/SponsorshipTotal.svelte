<script lang="ts">
  import { formatDollars, hasWholeDollars } from './format-dollars.ts';

  interface Props {
    cents: number;
  }

  let { cents }: Props = $props();
</script>

{#if !hasWholeDollars(cents)}
  <p class="text-sm text-slate-700">No sponsorships yet</p>
{:else}
  <p class="text-base">
    <span class="text-2xl font-semibold tabular-nums">{formatDollars(cents)}</span>
    <span class="text-sm text-slate-700">sponsored</span>
  </p>
{/if}
