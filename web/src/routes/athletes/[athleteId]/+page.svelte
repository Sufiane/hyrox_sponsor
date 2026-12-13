<script lang="ts">
  import ProfileHeader from '../../../lib/athletes/ProfileHeader.svelte';
  import RaceHistoryList from '../../../lib/athletes/RaceHistoryList.svelte';
  import SponsorshipTotal from '../../../lib/athletes/SponsorshipTotal.svelte';

  let { data } = $props();
</script>

<svelte:head>
  <title>{data.displayName} on Hyrox Sponsor</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-slate-900">
  <p class="text-sm"><a class="underline" href="/results">All races</a></p>

  <ProfileHeader displayName={data.displayName} score={data.trust.score} band={data.trust.band} />

  <section class="flex flex-col gap-2" aria-labelledby="sponsorship-heading">
    <h2 id="sponsorship-heading" class="text-base font-semibold">Sponsorship</h2>
    <SponsorshipTotal cents={data.lifetimeSponsorshipCents} />
  </section>

  <section class="flex flex-col gap-3" aria-labelledby="history-heading">
    <h2 id="history-heading" class="text-base font-semibold">Race history</h2>
    <RaceHistoryList entries={data.entries} truncated={data.entriesTruncated} />
  </section>
</main>
