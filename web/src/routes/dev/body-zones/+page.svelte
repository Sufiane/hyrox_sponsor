<script lang="ts">
  import { dev } from '$app/env';
  import SponsorCta from '../../../lib/athletes/SponsorCta.svelte';
  import type { UpcomingRace } from '../../../lib/athletes/SponsorCta.svelte';
  import { fixtureProfile } from '../../../lib/athletes/profile-fixtures.ts';

  const profile = fixtureProfile();
  const upcoming = profile.entries.filter((entry): entry is UpcomingRace => entry.zones != null);
</script>

{#if dev}
  <main class="min-h-screen bg-pitch p-4 sm:p-6">
    <div class="mx-auto max-w-4xl">
      <SponsorCta displayName={profile.displayName} {upcoming} />
    </div>
  </main>
{/if}
