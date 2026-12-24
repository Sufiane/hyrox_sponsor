<script lang="ts">
  import BodyZoneSpotlight from '../body-zones/BodyZoneSpotlight.svelte';

  interface NextRace {
    raceId: string;
    raceName: string;
    division: string;
  }

  interface Props {
    displayName: string;
    nextRace: NextRace | null;
  }

  const STEPS: readonly string[] = [
    'Athletes list body-zone space for an upcoming race',
    'Sponsors bid in a timed auction for one zone',
    'Payment is held in escrow until staff accept race proof',
  ];

  let { displayName, nextRace }: Props = $props();

  const ctaHref = $derived(
    nextRace == null
      ? '/results'
      : `/results/${encodeURIComponent(nextRace.raceId)}?division=${encodeURIComponent(nextRace.division)}`,
  );
  const ctaLabel = $derived(nextRace == null ? 'Browse all races' : `See ${nextRace.raceName} — next race`);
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
        {#if nextRace != null}
          <a class="text-sm font-bold underline underline-offset-4" href="/results">All races</a>
        {/if}
      </div>
    </div>
    <div class="bg-pitch p-4 sm:p-5">
      <BodyZoneSpotlight />
      <p class="mt-3 text-center text-xs text-white/80">
        Nine body zones sponsors bid on, per race. Tap a zone or drag to turn. Availability varies by race.
      </p>
    </div>
  </div>
</section>
