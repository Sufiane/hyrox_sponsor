<script lang="ts">
  import { BODY_MAP_VIEWS } from '@hyrox-sponsor/shared/body-map-geometry';
  import type { BodyMapView } from '@hyrox-sponsor/shared/body-map-geometry';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { demoZone, zoneAccessibleName } from './zones.ts';
  import type { ZonePrototypeProps } from './zones.ts';

  let { selected = null, hovered = $bindable(null), onselect, onhover }: ZonePrototypeProps = $props();

  let tiltX = $state(0);
  let tiltY = $state(0);
  let reducedMotion = $state(false);

  $effect(() => {
    reducedMotion = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  function handlePointerMove(event: PointerEvent): void {
    if (reducedMotion) {
      return;
    }

    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    const relX = (event.clientX - rect.left) / rect.width - 0.5;
    const relY = (event.clientY - rect.top) / rect.height - 0.5;

    tiltY = relX * 10;
    tiltX = relY * -8;
  }

  function resetTilt(): void {
    tiltX = 0;
    tiltY = 0;
  }

  function handleKeydown(event: KeyboardEvent, zone: BodyZone): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      onselect(zone);
    } else if (event.key === ' ') {
      event.preventDefault();
    }
  }

  function handleKeyup(event: KeyboardEvent, zone: BodyZone): void {
    if (event.key === ' ') {
      event.preventDefault();
      onselect(zone);
    }
  }

  function regionFill(zone: BodyZone, view: BodyMapView): string {
    const sponsored = demoZone(zone).availability === 'sponsored';
    const isSelected = selected === zone;
    const isHovered = hovered === zone;

    if (isSelected) {
      return 'url(#aGradSelected)';
    }

    if (isHovered) {
      return sponsored ? 'url(#aGradSponsoredHover)' : 'url(#aGradAvailableHover)';
    }

    if (sponsored) {
      return view.id === 'front' ? 'url(#aGradSponsored)' : 'url(#aGradSponsoredBack)';
    }

    return view.id === 'front' ? 'url(#aGradAvailable)' : 'url(#aGradAvailableBack)';
  }
</script>

<div class="tilt-scene" data-testid="prototype-a" onpointermove={handlePointerMove} onpointerleave={resetTilt}>
  <div class="tilt-card" style:transform={`rotateX(${tiltX}deg) rotateY(${tiltY}deg)`}>
    {#each BODY_MAP_VIEWS as view (view.id)}
      <svg
        class="h-auto w-full max-w-[190px]"
        viewBox={view.viewBox}
        role="group"
        aria-label={`Prototype A, ${view.label.toLowerCase()}, pseudo 3D`}
      >
        <defs>
          <linearGradient id="aGradAvailable" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#e8edf2" />
            <stop offset="0.45" stop-color="#aeb9c6" />
            <stop offset="1" stop-color="#6f7f92" />
          </linearGradient>
          <linearGradient id="aGradAvailableBack" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#cbd5e1" />
            <stop offset="0.5" stop-color="#8b9bb0" />
            <stop offset="1" stop-color="#5b6b80" />
          </linearGradient>
          <linearGradient id="aGradAvailableHover" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#ffffff" />
            <stop offset="1" stop-color="#9fb4c8" />
          </linearGradient>
          <linearGradient id="aGradSponsored" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#d9f99d" />
            <stop offset="0.5" stop-color="#a3e635" />
            <stop offset="1" stop-color="#65a30d" />
          </linearGradient>
          <linearGradient id="aGradSponsoredBack" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#bef264" />
            <stop offset="1" stop-color="#4d7c0f" />
          </linearGradient>
          <linearGradient id="aGradSponsoredHover" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#ecfccb" />
            <stop offset="1" stop-color="#84cc16" />
          </linearGradient>
          <linearGradient id="aGradSelected" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#7dd3fc" />
            <stop offset="1" stop-color="#0369a1" />
          </linearGradient>
          <linearGradient id="aSilhouette" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#334155" />
            <stop offset="1" stop-color="#111827" />
          </linearGradient>
          <radialGradient id="aSheen" cx="0.35" cy="0.2" r="0.9">
            <stop offset="0" stop-color="#ffffff" stop-opacity="0.35" />
            <stop offset="0.6" stop-color="#ffffff" stop-opacity="0" />
          </radialGradient>
        </defs>

        <!-- extruded depth: two offset silhouette copies behind the face -->
        <g transform="translate(5 6)" aria-hidden="true">
          <path d={view.silhouettePath} fill="#030712" opacity="0.55" />
        </g>
        <g transform="translate(2.5 3)" aria-hidden="true">
          <path d={view.silhouettePath} fill="#1e293b" opacity="0.8" />
        </g>
        <path d={view.silhouettePath} fill="url(#aSilhouette)" stroke="#64748b" stroke-width="1" />

        {#each view.regions as region (region.id)}
          {@const info = demoZone(region.zone)}
          <g
            class="region"
            role="button"
            tabindex="0"
            data-region-id={region.id}
            data-zone={region.zone}
            data-selected={selected === region.zone}
            data-hovered={hovered === region.zone}
            data-availability={info.availability}
            aria-label={zoneAccessibleName(region.zone, view.label)}
            aria-pressed={selected === region.zone}
            onclick={() => onselect(region.zone)}
            onkeydown={(event) => handleKeydown(event, region.zone)}
            onkeyup={(event) => handleKeyup(event, region.zone)}
            onpointerenter={() => onhover(region.zone)}
            onpointerleave={() => onhover(null)}
            onfocus={() => onhover(region.zone)}
            onblur={() => onhover(null)}
          >
            {#if region.hitPathData != null}
              <path class="touch-target" d={region.hitPathData} />
            {/if}
            <path
              d={region.pathData}
              fill={regionFill(region.zone, view)}
              stroke={selected === region.zone ? '#082f49' : '#0b0f14'}
              stroke-width={selected === region.zone ? 2.5 : 1.4}
            />
            <path d={region.pathData} fill="url(#aSheen)" pointer-events="none" />
          </g>
        {/each}
        <text x="100" y="470" text-anchor="middle" class="view-caption">{view.label}</text>
      </svg>
    {/each}
  </div>
  <div class="floor-shadow" style:transform={`translateX(${-tiltY * 3}px) scaleX(${1 - Math.abs(tiltY) * 0.01})`}></div>
  <p class="hint">Move pointer to tilt. Tab to a zone, Enter or Space to select.</p>
</div>

<style>
  .tilt-scene {
    perspective: 900px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.5rem;
    touch-action: manipulation;
  }

  .tilt-card {
    display: flex;
    gap: 1.5rem;
    justify-content: center;
    transform-style: preserve-3d;
    transition: transform 180ms ease-out;
    will-change: transform;
  }

  @media (prefers-reduced-motion: reduce) {
    .tilt-card {
      transition: none;
    }
  }

  .floor-shadow {
    width: 70%;
    height: 14px;
    border-radius: 9999px;
    background: radial-gradient(ellipse at center, rgb(0 0 0 / 0.55), transparent 70%);
    transition: transform 180ms ease-out;
  }

  .region {
    cursor: pointer;
    outline: none;
  }

  .region .touch-target {
    fill: transparent;
    stroke: none;
  }

  .region:focus-visible path[fill] {
    stroke: #f8fafc;
    stroke-width: 3;
    stroke-dasharray: 5 3;
  }

  .view-caption {
    font-size: 9px;
    letter-spacing: 0.18em;
    fill: #94a3b8;
    text-transform: uppercase;
  }

  .hint {
    font-size: 0.75rem;
    color: #94a3b8;
  }
</style>
