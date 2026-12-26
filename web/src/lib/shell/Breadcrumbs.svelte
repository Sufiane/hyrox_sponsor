<script lang="ts">
  import { LINK_CLASS } from '../ui/ui-classes.ts';

  export interface Crumb {
    label: string;
    href?: string;
  }

  interface Props {
    items: Crumb[];
  }

  let { items }: Props = $props();
</script>

<nav aria-label="Breadcrumb" class="text-sm">
  <ol class="flex flex-wrap items-center gap-x-2 text-ink-soft">
    {#each items as item, index (index)}
      <li class="flex items-center gap-x-2">
        {#if index === items.length - 1 || item.href == null}
          <span aria-current={index === items.length - 1 ? 'page' : undefined} class="font-medium text-ink">
            {item.label}
          </span>
        {:else}
          <a class="inline-flex min-h-11 items-center {LINK_CLASS}" href={item.href}>{item.label}</a>
          <span aria-hidden="true">/</span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>
