<script lang="ts">
  import {
    BADGE_BASE_CLASS,
    BADGE_NEUTRAL_CLASS,
    BADGE_SUCCESS_CLASS,
    BADGE_WARN_CLASS,
    BADGE_DANGER_CLASS,
    LINK_CLASS,
  } from '../ui/ui-classes.ts';
  import type { Step, StepState } from './entry-steps.ts';

  interface Props {
    steps: Step[];
  }

  let { steps }: Props = $props();

  const BADGES: Record<StepState, string> = {
    done: BADGE_SUCCESS_CLASS,
    todo: BADGE_WARN_CLASS,
    waiting: BADGE_NEUTRAL_CLASS,
    attention: BADGE_DANGER_CLASS,
    available: BADGE_NEUTRAL_CLASS,
  };
</script>

<ol class="flex flex-col gap-3" aria-label="Entry progress">
  {#each steps as step, index (step.id)}
    <li
      class="flex min-h-11 items-start gap-3 rounded border border-line bg-surface p-3 {step.current
        ? 'border-2 border-ink'
        : ''}"
      aria-current={step.current ? 'step' : undefined}
    >
      <span
        class="flex size-7 shrink-0 items-center justify-center rounded-full bg-pitch text-sm font-bold text-volt"
        aria-hidden="true"
      >
        {step.state === 'done' ? '✓' : index + 1}
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        {#if step.href != null}
          <a class="inline-flex min-h-11 items-center font-semibold {LINK_CLASS}" href={step.href}>{step.title}</a>
        {:else}
          <p class="font-semibold">{step.title}</p>
        {/if}
        <p class="w-fit {BADGE_BASE_CLASS} {BADGES[step.state]}">
          <span class="sr-only">Status: </span>{step.statusText}
        </p>
      </div>
    </li>
  {/each}
</ol>
