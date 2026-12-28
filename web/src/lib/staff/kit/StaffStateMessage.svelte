<script lang="ts">
  import { ERROR_CLASS, SECONDARY_BUTTON_CLASS } from '../../ui/ui-classes.ts';

  interface Props {
    variant: 'loading' | 'empty' | 'error';
    message: string;
    onRetry?: () => void;
  }

  let { variant, message, onRetry }: Props = $props();
</script>

{#if variant === 'error'}
  <div class="flex flex-col items-start gap-2">
    <p role="alert" class={ERROR_CLASS}>{message}</p>
    {#if onRetry != null}
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={onRetry}>Retry</button>
    {/if}
  </div>
{:else}
  <p role="status" class="max-w-md text-sm text-ink-soft">{message}</p>
{/if}
