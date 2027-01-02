<script lang="ts">
  import { navigating } from '$app/state';
  import FilterChips from '../../lib/athlete-search/FilterChips.svelte';
  import ResultsList from '../../lib/athlete-search/ResultsList.svelte';
  import SearchBox from '../../lib/athlete-search/SearchBox.svelte';
  import Seo from '../../lib/seo/Seo.svelte';
  import PageHeader from '../../lib/shell/PageHeader.svelte';
  import { LINK_CLASS } from '../../lib/ui/ui-classes.ts';

  let { data } = $props();

  const loading = $derived(navigating.to?.url.pathname === '/athletes');
</script>

<Seo
  title="Find athletes | Hyrox Sponsor"
  description="Search Hyrox athletes by name, race or division and sponsor a body zone in their next race."
  path="/athletes"
/>

<div class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">
  <PageHeader variant="hero" eyebrow="Hyrox Sponsor" title="Find athletes">
    <SearchBox params={data.params} races={data.races} />
  </PageHeader>

  <FilterChips params={data.params} races={data.races} />
  <ResultsList {data} {loading} />

  <p class="text-sm"><a class={LINK_CLASS} href="/results">Race results</a></p>
</div>
