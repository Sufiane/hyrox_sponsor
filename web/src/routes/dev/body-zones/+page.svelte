<script lang="ts">
  import { dev } from '$app/env';
  import BodyZoneSpotlight from '../../../lib/body-zones/BodyZoneSpotlight.svelte';
  import type { SpotlightZone } from '../../../lib/body-zones/zone-data.ts';

  const DEMO_ZONES: SpotlightZone[] = [
    { zone: 'LEFT_PEC', availability: 'sponsored', sponsorName: 'Nordic Fuel' },
    { zone: 'RIGHT_ARM', availability: 'sponsored', sponsorName: 'Apex Social' },
    { zone: 'LEFT_THIGH', availability: 'sponsored', sponsorName: 'Stride Labs' },
    { zone: 'UPPER_BACK', availability: 'sponsored', sponsorName: 'Volt Gym' },
  ];
</script>

{#if dev}
  <main class="min-h-screen bg-pitch p-6">
    <div class="mx-auto max-w-sm">
      <BodyZoneSpotlight zones={DEMO_ZONES} />
    </div>
  </main>
{/if}
