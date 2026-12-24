<script lang="ts">
  import { dev } from '$app/env';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import PrototypeA from '../../../lib/body-zones-spike/PrototypeA.svelte';
  import PrototypeB from '../../../lib/body-zones-spike/PrototypeB.svelte';
  import PrototypeC from '../../../lib/body-zones-spike/PrototypeC.svelte';
  import { DEMO_ZONES, demoZone } from '../../../lib/body-zones-spike/zones.ts';

  type PrototypeId = 'a' | 'b' | 'c';

  const PROTOTYPES: { id: PrototypeId; label: string; short: string }[] = [
    { id: 'a', label: 'A — Pseudo-3D SVG/CSS', short: 'A pseudo-3D' },
    { id: 'b', label: 'B — Real 3D (three.js)', short: 'B real 3D' },
    { id: 'c', label: 'C — Illustrated 2.5D', short: 'C 2.5D' },
  ];

  let active = $state<PrototypeId>('a');
  let selected = $state<BodyZone | null>('LEFT_PEC');
  let hovered = $state<BodyZone | null>(null);
  let pageFps = $state(0);

  const selectedInfo = $derived(selected == null ? null : demoZone(selected));
  const hoveredLabel = $derived(hovered == null ? '' : BODY_ZONE_LABELS[hovered]);

  $effect(() => {
    let rafId = 0;
    let frames = 0;
    let lastAt = performance.now();

    function tick(): void {
      rafId = requestAnimationFrame(tick);
      frames += 1;

      const now = performance.now();

      if (now - lastAt >= 500) {
        pageFps = Math.round((frames * 1000) / (now - lastAt));
        frames = 0;
        lastAt = now;
      }
    }

    tick();

    return () => cancelAnimationFrame(rafId);
  });

  function selectPrototype(id: PrototypeId): void {
    active = id;
    hovered = null;
  }
</script>

<svelte:head>
  <title>Body zones spike (dev)</title>
</svelte:head>

{#if !dev}
  <main class="min-h-screen bg-pitch p-6 text-slate-100">
    <h1 class="text-lg font-semibold">Dev only</h1>
    <p class="mt-2 text-sm text-slate-300">
      This spike route only renders in dev builds. Run <code>npm run dev</code> in <code>web/</code> and open
      <code>/dev/body-zones</code>.
    </p>
  </main>
{:else}
  <div class="min-h-screen bg-pitch text-slate-100">
    <main class="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6" data-testid="body-zones-spike">
      <header class="flex flex-col gap-2">
        <p class="text-xs font-bold tracking-widest text-volt uppercase">Spike · dev only · not linked in prod nav</p>
        <h1 class="text-2xl font-black tracking-tight">Body-zone spotlight: 3 prototypes, same 9 zones</h1>
        <p class="max-w-3xl text-sm text-slate-300">
          Same sponsorable zones as the profile (<code>BODY_ZONE_LABELS</code>), same front/back geometry (<code
            >BODY_MAP_VIEWS</code
          >). Demo data: 3 zones sponsored, 6 available. Selection state is shared across prototypes so you can flip
          tabs without losing your place. Nothing here touches the production profile.
        </p>
        <p class="text-sm text-slate-400">
          Page FPS (rAF, this tab): <span data-testid="page-fps" class="font-bold text-slate-100">{pageFps}</span>
          · Hovered: <span class="font-bold text-slate-100">{hoveredLabel === '' ? '—' : hoveredLabel}</span>
        </p>
      </header>

      <div role="tablist" aria-label="Body zone prototypes" class="flex flex-wrap gap-2">
        {#each PROTOTYPES as prototype (prototype.id)}
          <button
            type="button"
            role="tab"
            aria-selected={active === prototype.id}
            data-testid={`tab-${prototype.id}`}
            class="rounded-full px-4 py-2 text-sm font-bold {active === prototype.id
              ? 'bg-volt text-pitch'
              : 'border border-slate-600 bg-carbon text-slate-200'}"
            onclick={() => selectPrototype(prototype.id)}
          >
            {prototype.label}
          </button>
        {/each}
      </div>

      <div class="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section
          class="rounded-2xl border border-slate-700 bg-carbon p-4 md:p-6"
          role="tabpanel"
          tabindex="0"
          aria-label={PROTOTYPES.find((prototype) => prototype.id === active)?.label}
        >
          {#if active === 'a'}
            <PrototypeA
              {selected}
              {hovered}
              onselect={(zone) => (selected = zone)}
              onhover={(zone) => (hovered = zone)}
            />
          {:else if active === 'b'}
            <PrototypeB
              {selected}
              {hovered}
              onselect={(zone) => (selected = zone)}
              onhover={(zone) => (hovered = zone)}
            />
          {:else}
            <PrototypeC
              {selected}
              {hovered}
              onselect={(zone) => (selected = zone)}
              onhover={(zone) => (hovered = zone)}
            />
          {/if}
        </section>

        <aside class="flex flex-col gap-4">
          <section class="rounded-2xl border border-slate-700 bg-carbon p-4" aria-label="Selected zone">
            {#if selectedInfo == null}
              <h2 class="font-bold">No zone selected</h2>
              <p class="mt-1 text-sm text-slate-300">Click, tap, or tab to a zone.</p>
            {:else}
              <h2 class="text-lg font-black">{selectedInfo.label}</h2>
              {#if selectedInfo.availability === 'sponsored'}
                <p class="mt-1 inline-block bg-volt px-2 py-0.5 text-xs font-bold text-pitch">
                  Sponsored by {selectedInfo.sponsorName}
                </p>
                <p class="mt-2 text-sm text-slate-300">
                  Floor ${selectedInfo.priceDollars}. In prod this links to the winning auction / sponsor page.
                </p>
                <button type="button" class="mt-3 rounded-full bg-volt px-4 py-2 text-sm font-bold text-pitch" disabled>
                  View sponsor (demo)
                </button>
              {:else}
                <p class="mt-1 inline-block border border-volt px-2 py-0.5 text-xs font-bold text-volt">Available</p>
                <p class="mt-2 text-sm text-slate-300">
                  Starting bid ${selectedInfo.priceDollars}. In prod this opens the auction for this zone.
                </p>
                <button type="button" class="mt-3 rounded-full bg-volt px-4 py-2 text-sm font-bold text-pitch" disabled>
                  Bid on this zone (demo)
                </button>
              {/if}
            {/if}
            <p class="sr-only" role="status" aria-live="polite">
              {selectedInfo == null ? '' : `${selectedInfo.label} selected`}
            </p>
          </section>

          <section class="rounded-2xl border border-slate-700 bg-carbon p-4" aria-label="All nine zones">
            <h2 class="font-bold">
              All 9 zones <span class="text-sm font-normal text-slate-400">(keyboard fallback for every prototype)</span
              >
            </h2>
            <ul class="mt-3 flex flex-col gap-1.5">
              {#each DEMO_ZONES as info (info.zone)}
                <li>
                  <button
                    type="button"
                    aria-pressed={selected === info.zone}
                    data-testid={`zone-btn-${info.zone}`}
                    class="flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm {selected ===
                    info.zone
                      ? 'border-sky-300 bg-sky-950'
                      : 'border-slate-700 bg-pitch'}"
                    onclick={() => (selected = info.zone)}
                    onpointerenter={() => (hovered = info.zone)}
                    onpointerleave={() => (hovered = null)}
                    onfocus={() => (hovered = info.zone)}
                    onblur={() => (hovered = null)}
                  >
                    <span class="font-bold">{info.label}</span>
                    {#if info.availability === 'sponsored'}
                      <span class="bg-volt px-1.5 py-0.5 text-[11px] font-bold text-pitch">{info.sponsorName}</span>
                    {:else}
                      <span class="border border-slate-500 px-1.5 py-0.5 text-[11px] font-bold text-slate-200">
                        Available · ${info.priceDollars}
                      </span>
                    {/if}
                  </button>
                </li>
              {/each}
            </ul>
            <p class="mt-3 text-xs text-slate-400">
              A and C regions are also focusable in the figure (Tab, Enter/Space). B's canvas is pointer-only, so this
              list is its keyboard path — same pattern prod would need.
            </p>
          </section>
        </aside>
      </div>

      <section
        class="overflow-x-auto rounded-2xl border border-slate-700 bg-carbon p-4"
        aria-label="Prototype measurements"
      >
        <h2 class="font-bold">Measurements (measured on this branch, see PR description)</h2>
        <table class="mt-3 w-full min-w-[640px] text-left text-sm">
          <thead>
            <tr class="border-b border-slate-700 text-slate-300">
              <th class="py-2 pr-3 font-bold">Metric</th>
              <th class="py-2 pr-3 font-bold">A pseudo-3D</th>
              <th class="py-2 pr-3 font-bold">B real 3D</th>
              <th class="py-2 pr-3 font-bold">C illustrated 2.5D</th>
            </tr>
          </thead>
          <tbody class="text-slate-200">
            <tr class="border-b border-slate-800">
              <td class="py-2 pr-3 font-bold">Added JS (gzip, measured)</td>
              <td class="py-2 pr-3">Page chunk 3.3 KB total</td>
              <td class="py-2 pr-3">Page 2.9 KB + three lazy 187.6 KB</td>
              <td class="py-2 pr-3">Page chunk 3.6 KB total</td>
            </tr>
            <tr class="border-b border-slate-800">
              <td class="py-2 pr-3 font-bold">Mobile feel</td>
              <td class="py-2 pr-3">60 fps, tilt only</td>
              <td class="py-2 pr-3">60 fps desktop; watch low-end GPU</td>
              <td class="py-2 pr-3">60 fps, CSS pulse only</td>
            </tr>
            <tr class="border-b border-slate-800">
              <td class="py-2 pr-3 font-bold">Hit testing</td>
              <td class="py-2 pr-3">SVG path + fat hit path</td>
              <td class="py-2 pr-3">Raycast on zone meshes</td>
              <td class="py-2 pr-3">SVG path + fat hit path</td>
            </tr>
            <tr class="border-b border-slate-800">
              <td class="py-2 pr-3 font-bold">A11y fallback</td>
              <td class="py-2 pr-3">Focusable regions + list</td>
              <td class="py-2 pr-3">List only (canvas pointer)</td>
              <td class="py-2 pr-3">Focusable regions + list</td>
            </tr>
            <tr class="border-b border-slate-800">
              <td class="py-2 pr-3 font-bold">Asset licence</td>
              <td class="py-2 pr-3">None (in-repo SVG)</td>
              <td class="py-2 pr-3">three.js MIT; model procedural</td>
              <td class="py-2 pr-3">None (in-repo SVG)</td>
            </tr>
            <tr>
              <td class="py-2 pr-3 font-bold">Effort to productionize</td>
              <td class="py-2 pr-3">1–2 days</td>
              <td class="py-2 pr-3">1–2 weeks + asset QA</td>
              <td class="py-2 pr-3">3–5 days (illustration pass)</td>
            </tr>
          </tbody>
        </table>
        <p class="mt-2 text-xs text-slate-400">
          Exact chunk sizes are in the PR description (build output). B's figure is procedural code, so there is no
          model file to licence or host — the trade-off is it looks like a mannequin, not a photographed athlete.
        </p>
      </section>
    </main>
  </div>
{/if}
