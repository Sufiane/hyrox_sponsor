<script lang="ts">
  import RaceList from '../../lib/results/RaceList.svelte';
  import Seo from '../../lib/seo/Seo.svelte';
  import PageHeader from '../../lib/shell/PageHeader.svelte';

  let { data } = $props();
</script>

<Seo
  title="Race results | Hyrox Sponsor"
  description="Finish times and leaderboards from Hyrox races. Only times confirmed by staff are ranked."
  path="/results"
/>

<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">
  <PageHeader
    variant="hero"
    eyebrow="Hyrox Sponsor"
    title="Race results"
    subtitle="Finish times are reported by athletes. Only times confirmed by staff are ranked."
  />

  <RaceList races={data.races} nextCursor={data.nextCursor} />
</div>
