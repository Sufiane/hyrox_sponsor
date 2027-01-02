<script lang="ts">
  import { AUTH_INPUT_CLASS, ERROR_CLASS, HINT_CLASS, LABEL_CLASS, SECONDARY_BUTTON_CLASS } from './auth-classes.ts';

  interface Props {
    idPrefix: string;
    label: string;
    value: string;
    autocomplete: 'current-password' | 'new-password';
    error?: string | null;
    hint?: string;
  }

  let { idPrefix, label, value = $bindable(), autocomplete, error = null, hint }: Props = $props();

  let visible = $state(false);

  const describedBy = $derived(
    [hint != null ? `${idPrefix}-hint` : null, error != null ? `${idPrefix}-error` : null]
      .filter((id) => id != null)
      .join(' ') || undefined,
  );
</script>

<div class="flex flex-col gap-1">
  <label for={idPrefix} class={LABEL_CLASS}>{label}</label>
  <div class="flex gap-2">
    <input
      id={idPrefix}
      class="{AUTH_INPUT_CLASS} min-w-0 flex-1"
      type={visible ? 'text' : 'password'}
      {autocomplete}
      bind:value
      aria-invalid={error != null}
      aria-describedby={describedBy}
    />
    <button type="button" class="{SECONDARY_BUTTON_CLASS} min-h-11 min-w-16" onclick={() => (visible = !visible)}>
      {visible ? 'Hide' : 'Show'}
      <span class="sr-only">{label.toLowerCase()}</span>
    </button>
  </div>
  {#if hint != null}
    <p id="{idPrefix}-hint" class={HINT_CLASS}>{hint}</p>
  {/if}
  {#if error != null}
    <p id="{idPrefix}-error" class={ERROR_CLASS}>{error}</p>
  {/if}
</div>
