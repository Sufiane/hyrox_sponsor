<script lang="ts">
  import { bandLabel } from './trust-labels.ts';
  import type { TrustBand } from './trust-api.ts';

  interface Props {
    score: number;
    band: TrustBand;
  }

  const BAND_CLASSES: Record<TrustBand, { text: string; fill: string }> = {
    low: { text: 'text-red-800', fill: 'bg-red-700' },
    building: { text: 'text-amber-900', fill: 'bg-amber-600' },
    good: { text: 'text-green-900', fill: 'bg-green-700' },
    excellent: { text: 'text-emerald-900', fill: 'bg-emerald-700' },
  };

  let { score, band }: Props = $props();

  const shown = $derived(Math.min(Math.max(score, 0), 100));
  const label = $derived(bandLabel(band));
  const classes = $derived(BAND_CLASSES[band]);
</script>

<div
  role="meter"
  aria-label="Trust score"
  aria-valuenow={shown}
  aria-valuemin={0}
  aria-valuemax={100}
  aria-valuetext="{shown} out of 100, {label}"
  class="flex flex-col gap-2"
>
  <p class="flex items-baseline gap-2">
    <span class="text-4xl font-semibold tabular-nums text-slate-900">{shown}</span>
    <span class="text-sm text-slate-700">/ 100</span>
    <span class="text-sm font-medium {classes.text}">{label}</span>
  </p>
  <div class="h-2 overflow-hidden rounded bg-slate-200" aria-hidden="true">
    <div class="h-full rounded {classes.fill}" style:width="{shown}%"></div>
  </div>
</div>
