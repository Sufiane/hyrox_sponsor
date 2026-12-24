<script lang="ts">
  import RaceList from '../../lib/results/RaceList.svelte';
  import { EYEBROW_CLASS, HERO_CLASS, LINK_CLASS } from '../../lib/ui/ui-classes.ts';

  let { data } = $props();
</script>

<svelte:head>
  <title>Race results</title>
</svelte:head>

<main class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">
  <p class="text-sm"><a class={LINK_CLASS} href="/">Home</a></p>
  <header class="{HERO_CLASS} flex flex-col gap-2">
    <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
    <h1 class="text-2xl font-black tracking-tight uppercase">Race results</h1>
    <p class="text-sm text-white/80">
      Finish times are reported by athletes. Only times confirmed by staff are ranked.
    </p>
  </header>

  <RaceList races={data.races} nextCursor={data.nextCursor} />
</main>
