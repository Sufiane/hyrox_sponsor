<script lang="ts">
  import { navigating } from '$app/state';
  import FilterChips from '../../lib/athlete-search/FilterChips.svelte';
  import ResultsList from '../../lib/athlete-search/ResultsList.svelte';
  import SearchBox from '../../lib/athlete-search/SearchBox.svelte';
  import { EYEBROW_CLASS, HERO_CLASS, LINK_CLASS } from '../../lib/ui/ui-classes.ts';

  let { data } = $props();

  const loading = $derived(navigating.to?.url.pathname === '/athletes');
</script>

<svelte:head>
  <title>Find athletes | Hyrox Sponsor</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">
  <header class="{HERO_CLASS} flex flex-col gap-4">
    <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
    <h1 class="text-2xl font-black tracking-tight uppercase">Find athletes</h1>
    <SearchBox params={data.params} races={data.races} />
  </header>

  <FilterChips params={data.params} races={data.races} />
  <ResultsList {data} {loading} />

  <p class="text-sm"><a class={LINK_CLASS} href="/results">Race results</a></p>
</main>
