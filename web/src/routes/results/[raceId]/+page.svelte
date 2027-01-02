<script lang="ts">
  import { divisionLabel } from '../../../lib/results/division-label.ts';
  import DivisionNav from '../../../lib/results/DivisionNav.svelte';
  import { formatRaceDate } from '../../../lib/results/format-race-date.ts';
  import Leaderboard from '../../../lib/results/Leaderboard.svelte';
  import { RESULTS_PAGE_SIZE } from '../../../lib/results/results-types.ts';
  import Seo from '../../../lib/seo/Seo.svelte';
  import Breadcrumbs from '../../../lib/shell/Breadcrumbs.svelte';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';
  import { LINK_CLASS } from '../../../lib/ui/ui-classes.ts';

  let { data } = $props();

  const heading = $derived(data.division == null ? '' : divisionLabel(data.division));

  function divisionHref(division: string): string {
    return `?division=${encodeURIComponent(division)}`;
  }

  function pageHref(division: string, page: number): string {
    return `?division=${encodeURIComponent(division)}&page=${page}`;
  }
</script>

<Seo
  title="{data.race.name} results"
  description="Leaderboards and finish times for {data.race.name} in {data.race.location}."
  path={`/results/${encodeURIComponent(data.race.id)}`}
/>

<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">
  <Breadcrumbs items={[{ label: 'Races', href: '/results' }, { label: data.race.name }]} />
  <PageHeader
    variant="hero"
    eyebrow="Race results"
    title={data.race.name}
    subtitle="{data.race.location} · {formatRaceDate(data.race.date, data.race.timezone)}"
  />

  <p class="text-sm">
    <a
      class="inline-flex min-h-11 items-center {LINK_CLASS}"
      href="/auctions?raceId={encodeURIComponent(data.race.id)}"
    >
      Sponsor zones in this race
    </a>
  </p>

  {#if data.results != null && data.division != null}
    {@const division = data.division}
    <DivisionNav divisions={data.race.divisions} current={data.division} hrefFor={divisionHref} />

    <section class="flex flex-col gap-3" aria-labelledby="division-heading">
      <h2 id="division-heading" class="text-base font-semibold">{heading}</h2>
      <p class="text-sm text-ink-soft">
        {data.results.verifiedTotal} verified of {data.results.total}
        {data.results.total === 1 ? 'result' : 'results'}
      </p>
      <Leaderboard
        items={data.results.items}
        total={data.results.total}
        page={data.page}
        pageSize={RESULTS_PAGE_SIZE}
        caption={heading}
        hrefForPage={(page) => pageHref(division, page)}
      />
    </section>
  {:else}
    <p class="text-sm text-ink-soft">No results have been published for this race.</p>
  {/if}
</div>
