<script lang="ts">
  import { bandLabel } from './trust-labels.ts';
  import type { TrustBand } from './trust-api.ts';

  interface Props {
    score: number;
    band: TrustBand;
    theme?: 'light' | 'dark';
    compact?: boolean;
  }

  const BAND_CLASSES: Record<TrustBand, { text: string; fill: string; darkText: string; darkFill: string }> = {
    low: { text: 'text-red-800', fill: 'bg-red-700', darkText: 'text-red-300', darkFill: 'bg-red-400' },
    building: { text: 'text-amber-900', fill: 'bg-amber-600', darkText: 'text-amber-300', darkFill: 'bg-amber-400' },
    good: { text: 'text-green-900', fill: 'bg-green-700', darkText: 'text-lime-300', darkFill: 'bg-lime-400' },
    excellent: {
      text: 'text-emerald-900',
      fill: 'bg-emerald-700',
      darkText: 'text-emerald-300',
      darkFill: 'bg-emerald-400',
    },
  };

  let { score, band, theme = 'light', compact = false }: Props = $props();

  const shown = $derived(Math.min(Math.max(score, 0), 100));
  const label = $derived(bandLabel(band));
  const classes = $derived(BAND_CLASSES[band]);
  const isDark = $derived(theme === 'dark');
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
    <span
      class="{compact ? 'text-2xl sm:text-4xl' : 'text-4xl'} font-semibold tabular-nums {isDark
        ? 'text-white'
        : 'text-slate-900'}">{shown}</span
    >
    <span class="text-sm {isDark ? 'text-slate-300' : 'text-slate-700'}">/ 100</span>
    <span class="text-sm font-medium {isDark ? classes.darkText : classes.text}">{label}</span>
  </p>
  <div class="h-2 overflow-hidden rounded bg-slate-200 {isDark ? 'bg-white/15' : ''}" aria-hidden="true">
    <div class="trust-fill h-full rounded {isDark ? classes.darkFill : classes.fill}" style:width="{shown}%"></div>
  </div>
</div>

<style>
  .trust-fill {
    transform-origin: left;
  }

  @media (prefers-reduced-motion: no-preference) {
    .trust-fill {
      animation: trust-grow 900ms ease-out;
    }

    @keyframes trust-grow {
      from {
        transform: scaleX(0);
      }
    }
  }
</style>
