<script lang="ts">
  import RaceList from '../../lib/results/RaceList.svelte';
  import PageHeader from '../../lib/shell/PageHeader.svelte';

  let { data } = $props();
</script>

<svelte:head>
  <title>Race results</title>
</svelte:head>

<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">
  <PageHeader
    variant="hero"
    eyebrow="Hyrox Sponsor"
    title="Race results"
    subtitle="Finish times are reported by athletes. Only times confirmed by staff are ranked."
  />

  <RaceList races={data.races} nextCursor={data.nextCursor} />
</div>
