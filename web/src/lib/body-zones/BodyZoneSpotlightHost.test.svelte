<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import BodyZoneSpotlight from './BodyZoneSpotlight.svelte';
  import type { SpotlightZone } from './zone-data.ts';

  interface Props {
    zones?: readonly SpotlightZone[];
    onselect?: (zone: BodyZone | null) => void;
  }

  let { zones, onselect }: Props = $props();
  let selected = $state<BodyZone | null>(null);
</script>

<BodyZoneSpotlight {zones} bind:selected {onselect} />
<span data-testid="parent-selected">{selected ?? 'none'}</span>
<button type="button" onclick={() => (selected = 'LOWER_BACK')}>Parent picks lower back</button>
