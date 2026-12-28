<script lang="ts">
  import type { Snippet } from 'svelte';
  import { INPUT_CLASS, LABEL_CLASS, SECONDARY_BUTTON_CLASS } from '../../ui/ui-classes.ts';

  interface Props {
    query: string;
    onQuery: (query: string) => void;
    searchLabel?: string;
    filters?: Snippet;
    filterActive?: boolean;
    onClear?: () => void;
    countLabel: string;
  }

  let { query, onQuery, searchLabel = 'Search', filters, filterActive = false, onClear, countLabel }: Props = $props();

  const searchId = $props.id();

  let showClear = $derived(query !== '' || filterActive);
</script>

<div class="flex flex-col gap-2">
  <div class="flex flex-wrap items-end gap-3">
    <div class="flex min-w-48 flex-1 flex-col gap-1">
      <label for={searchId} class={LABEL_CLASS}>{searchLabel}</label>
      <input
        id={searchId}
        type="search"
        class={INPUT_CLASS}
        value={query}
        oninput={(event) => onQuery(event.currentTarget.value)}
      />
    </div>
    {@render filters?.()}
    {#if showClear && onClear != null}
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={onClear}>Clear filters</button>
    {/if}
  </div>
  <p aria-live="polite" class="text-sm text-ink-soft">{countLabel}</p>
</div>
