<script lang="ts">
  import { BODY_ZONES } from '@hyrox-sponsor/shared/body-zone';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import BodyZoneSvgFallback from './BodyZoneSvgFallback.svelte';
  import { chooseSpotlightMode, prefersReducedMotion, readDeviceSignals } from './capability.ts';
  import {
    AVAILABLE_SPOTLIGHT_ZONES,
    ZONE_VIEW,
    normalizeZones,
    zoneAccessibleName,
    zoneStatusText,
  } from './zone-data.ts';
  import type { BodyView, SpotlightZone } from './zone-data.ts';
  import type { SpotlightLook, SpotlightScene } from './spotlight-scene.ts';

  interface Props {
    zones?: readonly SpotlightZone[];
    modelUrl?: string;
    selected?: BodyZone | null;
    onselect?: (zone: BodyZone | null) => void;
  }

  let {
    zones = AVAILABLE_SPOTLIGHT_ZONES,
    modelUrl = '/models/athlete-body.glb',
    selected = $bindable(null),
    onselect,
  }: Props = $props();

  type Phase = 'svg' | 'loading' | 'ready';

  let phase = $state<Phase>('svg');
  let hovered = $state<BodyZone | null>(null);
  let view = $state<BodyView>('front');
  let look = $state<SpotlightLook>('scan');
  let canvasHost = $state<HTMLDivElement | null>(null);
  let labelLayer = $state<HTMLDivElement | null>(null);
  let scene = $state.raw<SpotlightScene | null>(null);

  const entries = $derived(normalizeZones(zones));
  const selectedEntry = $derived(entries.find((entry) => entry.zone === selected) ?? null);
  const showCanvas = $derived(phase !== 'svg');

  $effect(() => {
    const mode = chooseSpotlightMode(readDeviceSignals());

    if (mode === 'webgl') {
      phase = 'loading';
    }
  });

  $effect(() => {
    if (!showCanvas || canvasHost == null || labelLayer == null) {
      return;
    }

    const container = canvasHost;
    const layer = labelLayer;
    let cancelled = false;
    let created: SpotlightScene | null = null;

    function fallBack(): void {
      if (!cancelled) {
        scene = null;
        phase = 'svg';
      }
    }

    async function start(): Promise<void> {
      try {
        const module = await import('./spotlight-scene.ts');

        if (cancelled) {
          return;
        }

        created = new module.SpotlightScene({
          container,
          labelLayer: layer,
          modelUrl,
          reducedMotion: prefersReducedMotion(),
          look,
          onSelect: (zone) => {
            select(zone);
          },
          onHover: (zone) => {
            hovered = zone;
          },
          onSlow: () => {
            created?.dispose();
            fallBack();
          },
          onLost: fallBack,
        });
        await created.load(entries);

        if (!cancelled) {
          scene = created;
          phase = 'ready';
        }
      } catch {
        created?.dispose();
        fallBack();
      }
    }

    void start();

    return () => {
      cancelled = true;
      scene = null;
      created?.dispose();
    };
  });

  $effect(() => {
    scene?.setZones(entries);
  });

  $effect(() => {
    scene?.setSelected(selected);
  });

  $effect(() => {
    scene?.setLook(look);
  });

  function select(zone: BodyZone | null): void {
    selected = zone;
    onselect?.(zone);
  }

  function toggleZone(zone: BodyZone): void {
    const next = selected === zone ? null : zone;
    select(next);

    if (next != null) {
      view = ZONE_VIEW[next];
    }
  }

  function showView(next: BodyView): void {
    view = next;
    select(null);
    scene?.setView(next);
  }

  function rotate(radians: number): void {
    scene?.rotateBy(radians);
  }

  function entryFor(zone: BodyZone): SpotlightZone {
    return entries.find((entry) => entry.zone === zone) ?? { zone, availability: 'available', sponsorName: null };
  }

  const buttonBase =
    'px-2.5 py-1 text-xs font-bold focus-visible:ring-2 focus-visible:ring-volt focus-visible:ring-offset-2 focus-visible:ring-offset-pitch focus-visible:outline-none';
</script>

<div class="flex flex-col items-center gap-4" data-testid="body-zone-spotlight" data-phase={phase}>
  <div
    class="relative aspect-[4/5] w-full max-w-[340px] overflow-hidden bg-pitch"
    class:cursor-grab={phase === 'ready'}
  >
    {#if showCanvas}
      <div bind:this={canvasHost} class="absolute inset-0" data-testid="body-zone-canvas"></div>
      <div bind:this={labelLayer} class="pointer-events-none absolute inset-0 overflow-hidden"></div>
      {#if phase === 'loading'}
        <p
          class="absolute inset-0 flex items-center justify-center text-xs font-bold tracking-widest text-volt uppercase"
        >
          Loading 3D body…
        </p>
      {/if}
    {:else}
      <BodyZoneSvgFallback zones={entries} {view} {selected} onselect={toggleZone} />
    {/if}
  </div>

  <div class="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label="Body view">
    <button
      type="button"
      class="{buttonBase} {view === 'front' ? 'bg-volt text-pitch' : 'bg-carbon text-white'}"
      aria-pressed={view === 'front'}
      onclick={() => showView('front')}
    >
      Front
    </button>
    <button
      type="button"
      class="{buttonBase} {view === 'back' ? 'bg-volt text-pitch' : 'bg-carbon text-white'}"
      aria-pressed={view === 'back'}
      onclick={() => showView('back')}
    >
      Back
    </button>
    {#if phase === 'ready'}
      <button
        type="button"
        class="{buttonBase} bg-carbon text-white"
        aria-pressed={look === 'scan'}
        onclick={() => (look = look === 'scan' ? 'solid' : 'scan')}
      >
        Scan look
      </button>
      <button
        type="button"
        class="{buttonBase} bg-carbon text-white"
        aria-label="Rotate left"
        onclick={() => rotate(-0.45)}
      >
        ←
      </button>
      <button
        type="button"
        class="{buttonBase} bg-carbon text-white"
        aria-label="Rotate right"
        onclick={() => rotate(0.45)}
      >
        →
      </button>
    {/if}
  </div>

  <ul class="flex flex-wrap justify-center gap-1.5" aria-label="Sponsorable body zones">
    {#each BODY_ZONES as zone (zone)}
      {@const entry = entryFor(zone)}
      <li>
        <button
          type="button"
          class="{buttonBase} {selected === zone
            ? 'bg-volt text-pitch'
            : hovered === zone
              ? 'bg-white text-pitch'
              : entry.availability === 'sponsored'
                ? 'bg-volt/80 text-pitch'
                : entry.availability === 'held'
                  ? 'bg-amber-600 text-white'
                  : 'bg-carbon text-white'}"
          aria-pressed={selected === zone}
          aria-label={zoneAccessibleName(entry)}
          onclick={() => toggleZone(zone)}
        >
          {BODY_ZONE_LABELS[zone]}
        </button>
      </li>
    {/each}
  </ul>

  <p class="min-h-4 text-center text-xs font-bold text-volt" role="status" aria-live="polite">
    {#if selectedEntry != null}
      {BODY_ZONE_LABELS[selectedEntry.zone]}: {zoneStatusText(selectedEntry)}
    {/if}
  </p>
</div>
