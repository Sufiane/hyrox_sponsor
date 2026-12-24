<script lang="ts">
  import { BODY_MAP_VIEWS } from '@hyrox-sponsor/shared/body-map-geometry';
  import type { BodyMapView } from '@hyrox-sponsor/shared/body-map-geometry';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { demoZone, zoneAccessibleName } from './zones.ts';
  import type { ZonePrototypeProps } from './zones.ts';

  let { selected = null, hovered = $bindable(null), onselect, onhover }: ZonePrototypeProps = $props();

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

  function zoneFill(zone: BodyZone, view: BodyMapView): string {
    const sponsored = demoZone(zone).availability === 'sponsored';

    if (selected === zone) {
      return 'url(#cSelected)';
    }

    if (hovered === zone) {
      return sponsored ? 'url(#cSponsoredHover)' : 'url(#cAvailableHover)';
    }

    if (sponsored) {
      return 'url(#cSponsored)';
    }

    return view.id === 'front' ? 'url(#cSkinFront)' : 'url(#cSkinBack)';
  }

  function showGlow(zone: BodyZone): boolean {
    const info = demoZone(zone);

    return info.availability === 'available' && selected !== zone;
  }
</script>

<div class="flex flex-col items-center gap-2" data-testid="prototype-c">
  <div class="flex flex-wrap justify-center gap-6">
    {#each BODY_MAP_VIEWS as view (view.id)}
      <svg
        class="h-auto w-full max-w-[190px]"
        viewBox="0 0 200 480"
        role="group"
        aria-label={`Prototype C, ${view.label.toLowerCase()}, illustrated 2.5D`}
      >
        <defs>
          <linearGradient id="cSkinFront" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stop-color="#f3c79b" />
            <stop offset="0.55" stop-color="#d99e67" />
            <stop offset="1" stop-color="#b97a45" />
          </linearGradient>
          <linearGradient id="cSkinBack" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stop-color="#eab887" />
            <stop offset="1" stop-color="#a9713f" />
          </linearGradient>
          <linearGradient id="cAvailableHover" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stop-color="#ffd9ad" />
            <stop offset="1" stop-color="#d18a4e" />
          </linearGradient>
          <linearGradient id="cSponsored" x1="0" y1="0" x2="0.5" y2="1">
            <stop offset="0" stop-color="#fef08a" />
            <stop offset="1" stop-color="#eab308" />
          </linearGradient>
          <linearGradient id="cSponsoredHover" x1="0" y1="0" x2="0.5" y2="1">
            <stop offset="0" stop-color="#fef9c3" />
            <stop offset="1" stop-color="#facc15" />
          </linearGradient>
          <linearGradient id="cSelected" x1="0" y1="0" x2="0.5" y2="1">
            <stop offset="0" stop-color="#a5f3fc" />
            <stop offset="1" stop-color="#0891b2" />
          </linearGradient>
          <filter id="cGlowBlur" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
          <pattern
            id="cSponsorStripes"
            width="8"
            height="8"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="8" height="8" fill="none" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="#854d0e" stroke-width="2" opacity="0.35" />
          </pattern>
        </defs>

        <ellipse cx="100" cy="466" rx="62" ry="9" fill="#000000" opacity="0.35" />
        <path
          d={view.silhouettePath}
          fill={view.id === 'front' ? 'url(#cSkinFront)' : 'url(#cSkinBack)'}
          stroke="#5b3a1e"
          stroke-width="2"
          stroke-linejoin="round"
        />

        <!-- soft muscle shading, decorative only -->
        <g aria-hidden="true" opacity="0.28" stroke="#7c4a21" fill="none" stroke-width="1.4">
          {#if view.id === 'front'}
            <path d="M100 92 L100 132" />
            <path d="M70 128 Q80 134 98 132" />
            <path d="M102 132 Q120 134 130 128" />
            <path d="M40 110 Q40 145 40 172" />
            <path d="M160 110 Q160 145 160 172" />
          {:else}
            <path d="M100 92 L100 214" />
            <path d="M72 150 Q100 160 128 150" />
            <path d="M76 242 Q100 254 124 242" />
          {/if}
        </g>

        {#each view.regions as region (region.id)}
          {@const info = demoZone(region.zone)}
          {#if showGlow(region.zone)}
            <path class="glow-pulse" d={region.pathData} fill="#fbbf24" filter="url(#cGlowBlur)" aria-hidden="true" />
          {/if}
          <g
            class="region"
            role="button"
            tabindex="0"
            data-region-id={region.id}
            data-zone={region.zone}
            data-selected={selected === region.zone}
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
              fill={zoneFill(region.zone, view)}
              stroke="#5b3a1e"
              stroke-width={selected === region.zone ? 2.6 : 1.6}
              stroke-linejoin="round"
            />
            {#if info.availability === 'sponsored' && selected !== region.zone}
              <path d={region.pathData} fill="url(#cSponsorStripes)" pointer-events="none" />
            {/if}
            {#if region.zone === 'LEFT_PEC' && view.id === 'front'}
              <text
                x={region.anchor.x}
                y={region.anchor.y + 16}
                text-anchor="middle"
                class="sponsor-text"
                aria-hidden="true"
              >
                NORDIC
              </text>
            {/if}
            {#if region.zone === 'RIGHT_ARM' && view.id === 'front'}
              <text
                x={region.anchor.x}
                y={region.anchor.y}
                text-anchor="middle"
                class="sponsor-text-vertical"
                aria-hidden="true"
              >
                APEX
              </text>
            {/if}
            {#if region.zone === 'LEFT_THIGH' && view.id === 'front'}
              <text
                x={region.anchor.x}
                y={region.anchor.y}
                text-anchor="middle"
                class="sponsor-text"
                aria-hidden="true"
              >
                STRIDE
              </text>
            {/if}
          </g>
        {/each}
      </svg>
    {/each}
  </div>
  <p class="hint">Available zones glow. Sponsored zones wear the sponsor print. Tab + Enter works too.</p>
</div>

<style>
  .region {
    cursor: pointer;
    outline: none;
  }

  .region .touch-target {
    fill: transparent;
    stroke: none;
  }

  .region[data-selected='true'] path[fill] {
    stroke: #164e63;
  }

  .region:focus-visible path[fill] {
    stroke: #ffffff;
    stroke-width: 3;
    stroke-dasharray: 6 3;
  }

  .glow-pulse {
    animation: glow-pulse 2.2s ease-in-out infinite;
  }

  @keyframes glow-pulse {
    0%,
    100% {
      opacity: 0.25;
    }

    50% {
      opacity: 0.75;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .glow-pulse {
      animation: none;
      opacity: 0.4;
    }
  }

  .sponsor-text {
    font-size: 7.5px;
    font-weight: 700;
    letter-spacing: 0.08em;
    fill: #713f12;
    pointer-events: none;
  }

  .sponsor-text-vertical {
    font-size: 8px;
    font-weight: 700;
    letter-spacing: 0.2em;
    fill: #713f12;
    pointer-events: none;
  }

  .hint {
    font-size: 0.75rem;
    color: #94a3b8;
  }
</style>
