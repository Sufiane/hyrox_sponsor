<script lang="ts">
  import {
    ERROR_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
    STAFF_DESTRUCTIVE_BUTTON_CLASS,
  } from '../../ui/ui-classes.ts';

  interface Notes {
    label: string;
    required: boolean;
    max: number;
  }

  interface Props {
    open: boolean;
    title: string;
    consequence: string;
    confirmLabel: string;
    tone?: 'neutral' | 'destructive';
    notes?: Notes;
    busy?: boolean;
    error?: string | null;
    onConfirm: (notes: string) => void;
    onCancel: () => void;
  }

  let {
    open,
    title,
    consequence,
    confirmLabel,
    tone = 'neutral',
    notes,
    busy = false,
    error = null,
    onConfirm,
    onCancel,
  }: Props = $props();

  const uid = $props.id();
  const titleId = `${uid}-title`;
  const consequenceId = `${uid}-consequence`;
  const notesId = `${uid}-notes`;

  let dialog = $state<HTMLDialogElement>();
  let noteText = $state('');
  let opener: HTMLElement | null = null;

  let trimmedNotes = $derived(noteText.trim());
  let notesInvalid = $derived(
    notes != null && ((notes.required && trimmedNotes === '') || noteText.length > notes.max),
  );
  let confirmDisabled = $derived(busy || notesInvalid);

  function handleCancel(event: Event): void {
    event.preventDefault();

    if (!busy) {
      onCancel();
    }
  }

  function handleConfirm(): void {
    if (!confirmDisabled) {
      onConfirm(trimmedNotes);
    }
  }

  $effect(() => {
    if (dialog == null) {
      return;
    }

    if (open && !dialog.open) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      noteText = '';
      dialog.showModal();
    }

    if (!open && dialog.open) {
      dialog.close();
      opener?.focus();
      opener = null;
    }
  });
</script>

<dialog
  bind:this={dialog}
  aria-labelledby={titleId}
  aria-describedby={consequenceId}
  oncancel={handleCancel}
  class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded border border-line-strong bg-surface p-5 text-ink backdrop:bg-pitch/60"
>
  <div class="flex flex-col gap-4">
    <h2 id={titleId} class="text-lg font-semibold">{title}</h2>
    <p id={consequenceId} class="text-sm text-ink">{consequence}</p>
    {#if notes != null}
      <div class="flex flex-col gap-1">
        <label for={notesId} class={LABEL_CLASS}>{notes.label}</label>
        <textarea
          id={notesId}
          rows="3"
          maxlength={notes.max}
          class={INPUT_CLASS}
          bind:value={noteText}
        ></textarea>
        <p class={HINT_CLASS}>{noteText.length}/{notes.max}</p>
      </div>
    {/if}
    {#if error != null}
      <p role="alert" class={ERROR_CLASS}>{error}</p>
    {/if}
    <div class="flex flex-wrap justify-end gap-2">
      <button type="button" class={SECONDARY_BUTTON_CLASS} disabled={busy} onclick={onCancel}>Cancel</button>
      <button
        type="button"
        class={tone === 'destructive' ? STAFF_DESTRUCTIVE_BUTTON_CLASS : PRIMARY_BUTTON_CLASS}
        disabled={confirmDisabled}
        onclick={handleConfirm}
      >
        {busy ? 'Working...' : confirmLabel}
      </button>
    </div>
  </div>
</dialog>
