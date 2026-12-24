<script lang="ts">
  import TrustBadge from '../trust/TrustBadge.svelte';
  import type { TrustBand } from '../trust/trust-api.ts';
  import { formatDollars, hasWholeDollars } from './format-dollars.ts';

  interface Props {
    cents: number;
    racesListed: number;
    racesTruncated: boolean;
    score: number;
    band: TrustBand;
  }

  const TILE_CLASS = 'border-2 border-slate-900 bg-white p-3 shadow-[6px_6px_0_0_#0b0f14] sm:p-5';
  const LABEL_CLASS = 'text-[10px] font-bold uppercase tracking-widest text-slate-600 sm:text-xs';
  const VALUE_CLASS = 'text-xl font-black tabular-nums text-slate-900 sm:text-4xl';

  let { cents, racesListed, racesTruncated, score, band }: Props = $props();

  const sponsored = $derived(hasWholeDollars(cents));
  const racesValue = $derived(racesTruncated ? `${racesListed}+` : String(racesListed));
</script>

<section aria-label="Athlete stats" class="relative z-10 mx-3 -mt-14 grid grid-cols-3 gap-3 sm:mx-6 sm:gap-4">
  <div class={TILE_CLASS}>
    <p class={LABEL_CLASS}>Lifetime sponsored</p>
    {#if sponsored}
      <p class="{VALUE_CLASS} mt-1">{formatDollars(cents)}</p>
      <p class="mt-1 text-xs text-slate-700 sm:text-sm">sponsored to date</p>
    {:else}
      <p class="{VALUE_CLASS} mt-1">&mdash;</p>
      <p class="mt-1 text-xs text-slate-700 sm:text-sm">No sponsorships yet</p>
    {/if}
  </div>

  <div class={TILE_CLASS}>
    <p class={LABEL_CLASS}>Races listed</p>
    <p class="{VALUE_CLASS} mt-1">{racesValue}</p>
    <p class="mt-1 text-xs text-slate-700 sm:text-sm">verified bib entries</p>
  </div>

  <div class={TILE_CLASS}>
    <p class={LABEL_CLASS}>Trust score</p>
    <div class="mt-1 [&_p]:flex-wrap">
      <TrustBadge {score} {band} compact />
    </div>
  </div>
</section>
