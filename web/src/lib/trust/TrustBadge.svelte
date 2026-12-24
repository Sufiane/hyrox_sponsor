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
    low: { text: 'text-danger-ink', fill: 'bg-danger', darkText: 'text-danger-bg', darkFill: 'bg-danger-bg' },
    building: { text: 'text-alert-ink', fill: 'bg-alert-strong', darkText: 'text-alert-bg', darkFill: 'bg-alert-bg' },
    good: { text: 'text-success-ink', fill: 'bg-success-strong', darkText: 'text-volt', darkFill: 'bg-volt' },
    excellent: {
      text: 'text-success-ink',
      fill: 'bg-volt-dark',
      darkText: 'text-volt',
      darkFill: 'bg-volt',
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
        : 'text-ink'}">{shown}</span
    >
    <span class="text-sm {isDark ? 'text-white/80' : 'text-ink-soft'}">/ 100</span>
    <span class="text-sm font-medium {isDark ? classes.darkText : classes.text}">{label}</span>
  </p>
  <div class="h-2 overflow-hidden rounded bg-line {isDark ? 'bg-surface/15' : ''}" aria-hidden="true">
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
