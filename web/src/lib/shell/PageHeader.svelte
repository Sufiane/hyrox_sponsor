<script lang="ts">
  import type { Snippet } from 'svelte';
  import { EYEBROW_CLASS, EYEBROW_DARK_CLASS, HERO_CLASS, PAGE_SUB_CLASS, PAGE_TITLE_CLASS } from '../ui/ui-classes.ts';

  interface Props {
    eyebrow: string;
    title: string;
    subtitle?: string;
    variant?: 'plain' | 'hero';
    children?: Snippet;
  }

  let { eyebrow, title, subtitle, variant = 'plain', children }: Props = $props();

  const hero = $derived(variant === 'hero');
</script>

<header class={hero ? `${HERO_CLASS} flex flex-col gap-3` : 'flex flex-col gap-1'}>
  <p class={hero ? EYEBROW_CLASS : EYEBROW_DARK_CLASS}>{eyebrow}</p>
  <h1 class={hero ? 'text-2xl font-black tracking-tight uppercase' : PAGE_TITLE_CLASS}>{title}</h1>
  {#if subtitle != null}
    <p class={hero ? 'text-sm text-white/80' : `max-w-md ${PAGE_SUB_CLASS}`}>{subtitle}</p>
  {/if}
  {@render children?.()}
</header>
