<script lang="ts">
  import { page } from '$app/state';
  import ProfileHeader from '../../../lib/athletes/ProfileHeader.svelte';
  import RaceHistoryList from '../../../lib/athletes/RaceHistoryList.svelte';
  import SponsorshipTotal from '../../../lib/athletes/SponsorshipTotal.svelte';
  import ShareButton from '../../../lib/share/ShareButton.svelte';
  import { profileShareText, profileShareUrl } from '../../../lib/share/share-links.ts';

  let { data } = $props();

  const title = $derived(`${data.displayName} on Hyrox Sponsor`);
  const text = $derived(profileShareText(data.displayName));
  const url = $derived(profileShareUrl(page.url.origin, page.params.athleteId ?? ''));
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="robots" content="noindex" />
  <meta property="og:title" content={title} />
  <meta property="og:description" content={text} />
  <meta property="og:url" content={url} />
  <meta property="og:type" content="website" />
</svelte:head>

<main class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-slate-900">
  <p class="text-sm"><a class="underline" href="/results">All races</a></p>

  <ProfileHeader displayName={data.displayName} score={data.trust.score} band={data.trust.band} />

  <ShareButton {url} {title} {text} />

  <section class="flex flex-col gap-2" aria-labelledby="sponsorship-heading">
    <h2 id="sponsorship-heading" class="text-base font-semibold">Sponsorship</h2>
    <SponsorshipTotal cents={data.lifetimeSponsorshipCents} />
  </section>

  <section class="flex flex-col gap-3" aria-labelledby="history-heading">
    <h2 id="history-heading" class="text-base font-semibold">Race history</h2>
    <RaceHistoryList entries={data.entries} truncated={data.entriesTruncated} />
  </section>
</main>
