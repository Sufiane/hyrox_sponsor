<script lang="ts">
  import { BANNER_WARN_CLASS, LINK_CLASS } from '../ui/ui-classes.ts';
  import type { OwnEntry } from '../results/results-types.ts';

  interface Props {
    entry: OwnEntry;
  }

  let { entry }: Props = $props();
</script>

<aside aria-label="Entry context" class="{BANNER_WARN_CLASS} flex flex-col gap-1">
  <p>These prices apply to all your races, not just {entry.raceName}.</p>
  <a
    class="inline-flex min-h-11 w-fit items-center font-medium {LINK_CLASS}"
    href="/account/entries/{encodeURIComponent(entry.raceEntryId)}"
  >
    Back to entry
  </a>
</aside>
