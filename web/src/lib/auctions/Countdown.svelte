<script lang="ts">
  import { countdownAnnouncement, countdownText, remainingMs } from './auction-clock.ts';

  interface Props {
    targetIso: string;
    offsetMs: number;
    label: string;
    now?: () => number;
  }

  const TICK_MS = 1000;

  let { targetIso, offsetMs, label, now = Date.now }: Props = $props();

  let tick = $state(0);
  let announcement = $state('');
  let lastAnnounced = '';

  const remaining = $derived.by(() => {
    void tick;

    return remainingMs(targetIso, now(), offsetMs);
  });

  $effect(() => {
    const handle = setInterval(() => {
      tick += 1;
    }, TICK_MS);

    return () => clearInterval(handle);
  });

  $effect(() => {
    const text = countdownAnnouncement(remaining);

    if (text != null && text !== lastAnnounced) {
      lastAnnounced = text;
      announcement = text;
    }
  });
</script>

<div class="flex flex-col gap-1">
  <span class="text-xs font-bold tracking-wide uppercase">{label}</span>
  <span aria-hidden="true" class="text-4xl leading-none font-black tabular-nums sm:text-5xl">
    {countdownText(remaining)}
  </span>
  <span role="timer" aria-live="polite" class="sr-only">{label}: {announcement}</span>
</div>
