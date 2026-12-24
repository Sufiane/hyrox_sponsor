<script lang="ts">
  import { divisionLabel } from './division-label.ts';
  import type { PublicDivisionSummary } from './results-types.ts';

  interface Props {
    divisions: PublicDivisionSummary[];
    current: string | null;
    hrefFor: (division: string) => string;
  }

  let { divisions, current, hrefFor }: Props = $props();
</script>

<nav aria-label="Divisions">
  <ul class="flex flex-wrap gap-2">
    {#each divisions as entry (entry.division)}
      {@const active = entry.division === current}
      <li>
        <a
          class={`inline-flex items-baseline gap-1.5 rounded border px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark ${
            active ? 'border-pitch bg-pitch font-bold text-volt' : 'border-line-strong text-ink hover:bg-surface-muted'
          }`}
          href={hrefFor(entry.division)}
          aria-current={active ? 'page' : undefined}
        >
          {divisionLabel(entry.division)}
          <span class={active ? 'text-volt/80' : 'text-ink-soft'}>{entry.resultCount}</span>
        </a>
      </li>
    {/each}
  </ul>
</nav>
