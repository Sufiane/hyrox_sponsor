<script lang="ts">
  import { tick } from 'svelte';
  import {
    BANNER_DANGER_CLASS,
    ERROR_CLASS,
    HINT_CLASS,
    INPUT_CLASS,
    LABEL_CLASS,
    PRIMARY_BUTTON_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import type { ApiResult } from '../results/api-result.ts';
  import { checkBib } from './bib-check.ts';
  import { checkDocument, formatFileSize } from './document-check.ts';
  import { entryErrorMessage, isFinalUploadError } from './entry-errors.ts';
  import type { UploadedDocument } from './entry-types.ts';

  export interface UploadInput {
    file: File;
    bibNumber: string;
    onProgress: (fraction: number) => void;
  }

  interface Props {
    upload: (input: UploadInput) => Promise<ApiResult<UploadedDocument>>;
    onuploaded: () => void;
    onblocked: (code: string) => void;
    replacing?: boolean;
    initialBib?: string;
  }

  let { upload, onuploaded, onblocked, replacing = false, initialBib = '' }: Props = $props();

  let file = $state<File | null>(null);
  let preview = $state<string | null>(null);
  // svelte-ignore state_referenced_locally
  let bib = $state(initialBib);
  let fileError = $state<string | null>(null);
  let bibError = $state<string | null>(null);
  let serverError = $state<string | null>(null);
  let uploading = $state(false);
  let progress = $state(0);
  let fileInput = $state<HTMLInputElement | null>(null);
  let bibInput = $state<HTMLInputElement | null>(null);

  const percent = $derived(Math.round(progress * 100));
  const isImage = $derived(file != null && file.type.startsWith('image/'));

  $effect(() => {
    if (file == null || !isImage) {
      preview = null;

      return;
    }

    const url = URL.createObjectURL(file);

    preview = url;

    return () => URL.revokeObjectURL(url);
  });

  function handleFile(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const chosen = input.files?.[0] ?? null;
    const code = chosen == null ? null : checkDocument(chosen);

    serverError = null;
    fileError = code == null ? null : entryErrorMessage(code);

    if (code != null) {
      input.value = '';
      file = null;

      return;
    }

    file = chosen;
  }

  function clearFile(): void {
    file = null;

    if (fileInput != null) {
      fileInput.value = '';
    }
  }

  async function replaceFile(): Promise<void> {
    clearFile();
    fileError = null;
    await tick();
    fileInput?.focus();
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (uploading) {
      return;
    }

    serverError = null;
    fileError = file == null ? entryErrorMessage('document_missing') : null;

    const bibResult = checkBib(bib);

    bibError = bibResult.ok ? null : bibResult.error;

    if (file == null || !bibResult.ok) {
      await tick();
      (fileError != null ? fileInput : bibInput)?.focus();

      return;
    }

    uploading = true;
    progress = 0;

    try {
      const result = await upload({
        file,
        bibNumber: bibResult.value,
        onProgress: (fraction) => {
          progress = fraction;
        },
      });

      if (result.ok) {
        clearFile();
        onuploaded();

        return;
      }

      serverError = entryErrorMessage(result.code, result.status);

      if (isFinalUploadError(result.code)) {
        onblocked(result.code);
      }
    } catch {
      serverError = entryErrorMessage('request_failed');
    } finally {
      uploading = false;
    }
  }
</script>

<form id="bib-upload" class="flex w-full flex-col gap-5" novalidate onsubmit={handleSubmit}>
  <h2 class="text-base font-semibold">{replacing ? 'Upload a new document' : 'Upload your bib document'}</h2>

  <div class="flex flex-col gap-1">
    <label for="bib-number" class={LABEL_CLASS}>Bib number</label>
    <input
      id="bib-number"
      class="{INPUT_CLASS} min-h-11"
      type="text"
      maxlength="20"
      autocomplete="off"
      required
      disabled={uploading}
      aria-invalid={bibError != null}
      aria-describedby="bib-number-hint{bibError == null ? '' : ' bib-number-error'}"
      bind:value={bib}
      bind:this={bibInput}
    />
    <p id="bib-number-hint" class={HINT_CLASS}>The number on your race bib or your entry confirmation.</p>
    {#if bibError != null}
      <p id="bib-number-error" class={ERROR_CLASS}>{bibError}</p>
    {/if}
  </div>

  <div class="flex flex-col gap-1">
    <label for="bib-document" class={LABEL_CLASS}>Photo or PDF</label>
    <input
      id="bib-document"
      class="{INPUT_CLASS} min-h-11 text-sm {file == null ? '' : 'sr-only'}"
      type="file"
      accept="image/jpeg,image/png,image/webp,application/pdf"
      disabled={uploading}
      aria-invalid={fileError != null}
      aria-describedby="bib-document-hint{fileError == null ? '' : ' bib-document-error'}"
      onchange={handleFile}
      bind:this={fileInput}
    />
    <p id="bib-document-hint" class={HINT_CLASS}>JPEG, PNG, WebP or PDF, up to 10 MB. Only staff can see it.</p>
    {#if fileError != null}
      <p id="bib-document-error" class={ERROR_CLASS}>{fileError}</p>
    {/if}

    {#if file != null}
      <div class="mt-1 flex flex-col gap-2 rounded border border-line bg-surface-muted p-3">
        {#if preview != null}
          <img
            src={preview}
            alt="Preview of {file.name}"
            class="max-h-56 w-fit max-w-full rounded border border-line"
          />
        {:else}
          <div class="flex items-center gap-3">
            <span
              class="flex size-12 items-center justify-center rounded bg-pitch text-xs font-bold text-volt"
              aria-hidden="true">PDF</span
            >
            <span class="text-sm font-medium">PDF document</span>
          </div>
        {/if}
        <p class="text-sm break-all">{file.name} <span class="text-ink-soft">({formatFileSize(file.size)})</span></p>
        <button
          type="button"
          class="{SECONDARY_BUTTON_CLASS} min-h-11 self-start px-4"
          disabled={uploading}
          onclick={replaceFile}
        >
          Replace file
        </button>
      </div>
    {/if}
  </div>

  {#if uploading}
    <div class="flex flex-col gap-1">
      <progress class="h-3 w-full" max="1" value={progress} aria-label="Upload progress"></progress>
      <p class="text-sm text-ink-soft" aria-live="polite">Uploading... {percent}%</p>
    </div>
  {/if}

  <div role="alert">
    {#if serverError != null}
      <p class={BANNER_DANGER_CLASS}>{serverError}</p>
    {/if}
  </div>

  <button type="submit" class="{PRIMARY_BUTTON_CLASS} min-h-11" disabled={uploading} aria-busy={uploading}>
    {uploading ? 'Uploading...' : replacing ? 'Send new document' : 'Send document'}
  </button>
</form>
