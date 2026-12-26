<script lang="ts">
  import { BODY_MAP_VIEWS } from '@hyrox-sponsor/shared/body-map-geometry';
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import type { BodyView, SpotlightZone } from './zone-data.ts';

  interface Props {
    zones: readonly SpotlightZone[];
    view: BodyView;
    selected: BodyZone | null;
    onselect: (zone: BodyZone) => void;
  }

  const HELD_FILL = '#b45309';

  let { zones, view, selected, onselect }: Props = $props();

  const activeView = $derived(BODY_MAP_VIEWS.find((candidate) => candidate.id === view) ?? BODY_MAP_VIEWS[0]);

  function entryFor(zone: BodyZone): SpotlightZone | undefined {
    return zones.find((candidate) => candidate.zone === zone);
  }

  function fillFor(zone: BodyZone): string {
    if (selected === zone) {
      return '#d9f99d';
    }

    const availability = entryFor(zone)?.availability;

    if (availability === 'sponsored') {
      return '#a3e635';
    }

    return availability === 'held' ? HELD_FILL : '#334155';
  }
</script>

<svg
  class="mx-auto h-full max-h-full w-auto max-w-full"
  viewBox={activeView.viewBox}
  aria-hidden="true"
  focusable="false"
  data-testid="body-zone-svg"
>
  <path d={activeView.silhouettePath} fill="#273344" stroke="#475569" stroke-width="1" />
  {#each activeView.regions as region (region.id)}
    <path
      d={region.pathData}
      fill={fillFor(region.zone)}
      stroke="#0b0f14"
      stroke-width="1.5"
      role="presentation"
      onclick={() => onselect(region.zone)}
    />
  {/each}
</svg>
