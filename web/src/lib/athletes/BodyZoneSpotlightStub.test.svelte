<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import type { SpotlightZone } from '../body-zones/zone-data.ts';

  let { zones = [], selected = $bindable(null) }: { zones?: readonly SpotlightZone[]; selected?: BodyZone | null } =
    $props();
</script>

<div
  data-testid="spotlight-stub"
  data-selected={selected ?? ''}
  data-zones={JSON.stringify(zones.map((entry) => `${entry.zone}:${entry.availability}`))}
>
  <button type="button" onclick={() => (selected = 'LEFT_PEC')}>pick zone</button>
</div>
