<script lang="ts">
  import { BODY_MAP_VIEWS } from '@hyrox-sponsor/shared/body-map-geometry';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';

  const HIGHLIGHTED_ZONES: readonly BodyZone[] = [
    'LEFT_PEC',
    'RIGHT_PEC',
    'LEFT_ARM',
    'RIGHT_ARM',
    'LEFT_THIGH',
    'RIGHT_THIGH',
  ];

  const frontView = BODY_MAP_VIEWS.find((view) => view.id === 'front') ?? BODY_MAP_VIEWS[0];

  function isHighlighted(zone: BodyZone): boolean {
    return HIGHLIGHTED_ZONES.includes(zone);
  }
</script>

<div class="flex flex-col items-center gap-4">
  <svg class="h-auto w-full max-w-[200px]" viewBox={frontView.viewBox} aria-hidden="true" focusable="false">
    <path d={frontView.silhouettePath} fill="#273344" stroke="#475569" stroke-width="1" />
    {#each frontView.regions as region (region.id)}
      <path
        d={region.pathData}
        fill={isHighlighted(region.zone) ? '#a3e635' : '#1b2534'}
        stroke={isHighlighted(region.zone) ? '#0b0f14' : '#475569'}
        stroke-width={isHighlighted(region.zone) ? 2 : 1}
      />
    {/each}
  </svg>
  <ul class="flex flex-wrap justify-center gap-1.5" aria-label="Example front body zones">
    {#each HIGHLIGHTED_ZONES as zone (zone)}
      <li class="bg-volt px-2 py-0.5 text-xs font-bold text-pitch">{BODY_ZONE_LABELS[zone]}</li>
    {/each}
  </ul>
</div>
