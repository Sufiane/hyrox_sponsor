<script lang="ts">
  import { page } from '$app/state';
  import ProfileHeader from '../../../lib/athletes/ProfileHeader.svelte';
  import ProfileStats from '../../../lib/athletes/ProfileStats.svelte';
  import RaceHistoryList from '../../../lib/athletes/RaceHistoryList.svelte';
  import SponsorCta from '../../../lib/athletes/SponsorCta.svelte';
  import ShareButton from '../../../lib/share/ShareButton.svelte';
  import { profileShareText, profileShareUrl } from '../../../lib/share/share-links.ts';
  import type { ProfileEntry } from '../../../lib/athletes/athlete-profile-api.ts';
  import { LINK_CLASS } from '../../../lib/ui/ui-classes.ts';

  let { data } = $props();

  const title = $derived(`${data.displayName} on Hyrox Sponsor`);
  const text = $derived(profileShareText(data.displayName));
  const url = $derived(profileShareUrl(page.url.origin, page.params.athleteId ?? ''));

  function nearestUpcoming(entries: ProfileEntry[]): ProfileEntry | null {
    const nowMs = Date.now();
    let nearest: ProfileEntry | null = null;

    for (const entry of entries) {
      const entryMs = new Date(entry.date).getTime();

      if (entryMs > nowMs && (nearest == null || entryMs < new Date(nearest.date).getTime())) {
        nearest = entry;
      }
    }

    return nearest;
  }

  const nextRace = $derived(nearestUpcoming(data.entries));
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="robots" content="noindex" />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={text} />
  <meta property="og:url" content={url} />
  <meta property="og:type" content="website" />
</svelte:head>

<main class="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-6 text-ink sm:px-6">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <p class="text-sm"><a class={LINK_CLASS} href="/results">All races</a></p>
    <ShareButton {url} {title} {text} />
  </div>

  <div class="flex flex-col">
    <ProfileHeader displayName={data.displayName} country={data.country} />
    <ProfileStats
      cents={data.lifetimeSponsorshipCents}
      racesListed={data.entries.length}
      racesTruncated={data.entriesTruncated}
      score={data.trust.score}
      band={data.trust.band}
    />
  </div>

  <SponsorCta displayName={data.displayName} {nextRace} />

  <section class="flex flex-col gap-3" aria-labelledby="history-heading">
    <h2 id="history-heading" class="text-2xl font-black tracking-tight uppercase">Race history</h2>
    <RaceHistoryList entries={data.entries} truncated={data.entriesTruncated} />
  </section>

  <p class="text-xs text-ink-soft">
    Hyrox Sponsor is an independent marketplace and is not affiliated with, endorsed or sponsored by HYROX or its
    organisers.
  </p>
</main>
