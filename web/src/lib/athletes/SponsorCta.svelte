<script lang="ts" module>
  import type { ProfileEntry, ProfileZone } from './athlete-profile-api.ts';

  export type UpcomingRace = ProfileEntry & { zones: ProfileZone[] };
</script>

<script lang="ts">
  import type { BodyZone } from '@hyrox-sponsor/shared/body-zone';
  import { BODY_ZONE_LABELS } from '@hyrox-sponsor/shared/body-zone-labels';
  import BodyZoneSpotlight from '../body-zones/BodyZoneSpotlight.svelte';
  import { AVAILABLE_SPOTLIGHT_ZONES, spotlightZonesFromProfile } from '../body-zones/zone-data.ts';
  import { formatRaceDate } from '../results/format-race-date.ts';

  interface Props {
    displayName: string;
    upcoming: UpcomingRace[];
  }

  const STEPS: readonly string[] = [
    'Athletes list body-zone space for an upcoming race',
    'Sponsors bid in a timed auction for one zone',
    'Payment is held in escrow until staff accept race proof',
  ];

  let { displayName, upcoming }: Props = $props();

  let selectedRaceId = $state<string | null>(null);
  let selectedZone = $state<BodyZone | null>(null);

  const sorted = $derived([...upcoming].sort((first, second) => first.date.localeCompare(second.date)));
  const selectedRace = $derived(sorted.find((race) => race.raceId === selectedRaceId) ?? sorted[0] ?? null);
  const isNextRace = $derived(selectedRace != null && selectedRace.raceId === sorted[0]?.raceId);
  const spotlightZones = $derived(
    selectedRace == null ? [...AVAILABLE_SPOTLIGHT_ZONES] : spotlightZonesFromProfile(selectedRace.zones),
  );

  $effect(() => {
    void selectedRace?.raceId;
    selectedZone = null;
  });

  const selectedZoneEntry = $derived(
    selectedZone == null ? null : (selectedRace?.zones.find((entry) => entry.zone === selectedZone) ?? null),
  );
  const auctionId = $derived(selectedZoneEntry?.auctionId ?? null);

  const ctaHref = $derived.by(() => {
    if (auctionId != null) {
      return `/auctions/${encodeURIComponent(auctionId)}`;
    }

    if (selectedRace == null) {
      return '/results';
    }

    return `/results/${encodeURIComponent(selectedRace.raceId)}?division=${encodeURIComponent(selectedRace.division)}`;
  });
  const ctaLabel = $derived.by(() => {
    if (auctionId != null && selectedZoneEntry != null) {
      const zoneLabel = BODY_ZONE_LABELS[selectedZoneEntry.zone];

      return selectedZoneEntry.state === 'sponsored'
        ? `See final price for ${zoneLabel}`
        : `View auction for ${zoneLabel}`;
    }

    if (selectedRace == null) {
      return 'Browse all races';
    }

    return `See ${selectedRace.raceName}${isNextRace ? ' — next race' : ''}`;
  });
</script>

<section aria-labelledby="sponsor-heading" class="bg-volt p-5 text-pitch sm:p-8">
  <div class="grid items-center gap-6 md:grid-cols-2">
    <div class="flex flex-col gap-4">
      <h2 id="sponsor-heading" class="text-3xl leading-none font-black tracking-tight uppercase sm:text-4xl">
        Sponsor {displayName}
      </h2>
      <ol class="flex flex-col gap-2 text-sm font-medium">
        {#each STEPS as step, index (step)}
          <li class="flex items-baseline gap-2">
            <span class="bg-pitch px-1.5 py-0.5 text-xs font-black text-volt">{index + 1}</span>
            <span>{step}</span>
          </li>
        {/each}
      </ol>
      <div class="flex flex-wrap items-center gap-4">
        <a
          href={ctaHref}
          class="bg-pitch px-5 py-3 text-sm font-bold text-volt focus-visible:ring-2 focus-visible:ring-pitch focus-visible:ring-offset-2 focus-visible:ring-offset-volt focus-visible:outline-none"
        >
          {ctaLabel}
        </a>
        {#if selectedRace != null}
          <a class="text-sm font-bold underline underline-offset-4" href="/results">All races</a>
        {/if}
      </div>
    </div>
    <div class="bg-pitch p-4 sm:p-5">
      {#if sorted.length > 1}
        <div role="group" aria-labelledby="race-switcher-label" class="mb-4 flex flex-col gap-2">
          <span id="race-switcher-label" class="text-xs font-bold tracking-wide text-white/80 uppercase">Race</span>
          <div class="flex flex-wrap gap-2">
            {#each sorted as race (race.raceId)}
              <button
                type="button"
                aria-pressed={race.raceId === selectedRace?.raceId}
                onclick={() => (selectedRaceId = race.raceId)}
                class="flex min-h-11 flex-col items-start border border-white/40 px-3 py-1.5 text-left text-xs font-bold text-white focus-visible:ring-2 focus-visible:ring-volt focus-visible:outline-none aria-pressed:border-volt aria-pressed:bg-volt aria-pressed:text-pitch"
              >
                <span>{race.raceName}</span>
                <span class="font-medium">{formatRaceDate(race.date, race.timezone)}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
      <BodyZoneSpotlight zones={spotlightZones} bind:selected={selectedZone} />
      <p class="mt-3 text-center text-xs text-white/80">
        Nine body zones sponsors bid on, per race. Tap a zone or drag to turn. Each zone shows available, leading bid
        held or sponsored.
      </p>
    </div>
  </div>
</section>
