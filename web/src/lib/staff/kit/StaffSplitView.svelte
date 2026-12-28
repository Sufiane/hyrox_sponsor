<script lang="ts">
  import type { Snippet } from 'svelte';
  import { SECONDARY_BUTTON_CLASS } from '../../ui/ui-classes.ts';

  interface Props {
    hasSelection: boolean;
    selectionKey?: string | null;
    detailLabel: string;
    listLabel?: string;
    emptyLabel?: string;
    onBack: () => void;
    list: Snippet;
    detail: Snippet;
  }

  let {
    hasSelection,
    selectionKey = null,
    detailLabel,
    listLabel = 'List',
    emptyLabel = 'Select an entry',
    onBack,
    list,
    detail,
  }: Props = $props();

  let detailPane = $state<HTMLElement>();
  let listHeading = $state<HTMLElement>();
  let previousKey: string | null | undefined;

  $effect(() => {
    const key = selectionKey;

    if (previousKey === undefined) {
      previousKey = key;

      return;
    }

    if (key !== previousKey) {
      previousKey = key;

      if (key !== null) {
        detailPane?.focus();
      } else {
        listHeading?.focus();
      }
    }
  });

  function handleKeydown(event: KeyboardEvent): void {
    const inDialog = event.target instanceof Element && event.target.closest('dialog') != null;

    if (event.key === 'Escape' && hasSelection && !event.defaultPrevented && !inDialog) {
      onBack();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class="grid gap-4 md:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
  <div class={hasSelection ? 'hidden md:block' : 'block'}>
    <h2 bind:this={listHeading} tabindex="-1" class="sr-only focus:outline-none">{listLabel}</h2>
    {@render list()}
  </div>
  <section
    bind:this={detailPane}
    tabindex="-1"
    aria-label={detailLabel}
    aria-live="off"
    class={`${hasSelection ? 'flex' : 'hidden md:flex'} min-w-0 flex-col gap-3 focus:outline-none`}
  >
    {#if hasSelection}
      <div class="md:hidden">
        <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={onBack}>Back to list</button>
      </div>
      {@render detail()}
    {:else}
      <p class="rounded border border-dashed border-line p-6 text-sm text-ink-soft">{emptyLabel}</p>
    {/if}
  </section>
</div>
