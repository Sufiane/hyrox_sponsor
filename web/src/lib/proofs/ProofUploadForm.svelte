<script lang="ts">
  import { ERROR_CLASS, INPUT_CLASS, LABEL_CLASS, PRIMARY_BUTTON_CLASS } from '../auth/auth-classes.ts';
  import { uploadDirect } from './direct-upload.ts';
  import type { ProofApi } from './proof-api.ts';
  import { proofErrorMessage } from './proof-errors.ts';
  import { checkProofMedia, PROOF_ACCEPT } from './proof-media-check.ts';
  import type { ProofMediaCheck } from './proof-media-check.ts';

  interface Props {
    auctionId: string;
    api: ProofApi;
    onSubmitted: () => void;
  }

  type Phase = 'idle' | 'requesting' | 'uploading' | 'confirming';

  let { auctionId, api, onSubmitted }: Props = $props();

  const CHECK_MESSAGES: Record<Exclude<ProofMediaCheck, 'ok'>, string> = {
    type_unsupported: proofErrorMessage('proof_media_type_unsupported'),
    too_large: proofErrorMessage('proof_media_too_large'),
    empty: 'That file is empty. Choose another one.',
  };

  let file = $state<File | null>(null);
  let phase = $state<Phase>('idle');
  let progress = $state(0);
  let formError = $state<string | null>(null);

  const inputId = $derived(`proof-file-${auctionId}`);
  const pending = $derived(phase !== 'idle');
  const buttonLabel = $derived(
    phase === 'idle' ? 'Upload proof' : phase === 'confirming' ? 'Finishing...' : 'Uploading...',
  );

  function handleFile(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const chosen = input.files?.[0] ?? null;
    const check = chosen == null ? 'ok' : checkProofMedia(chosen);

    if (check === 'ok') {
      formError = null;
      file = chosen;

      return;
    }

    formError = CHECK_MESSAGES[check];
    file = null;
    input.value = '';
  }

  async function handleSubmit(event: SubmitEvent): Promise<void> {
    event.preventDefault();

    if (file == null) {
      formError = 'Choose a photo or video first.';

      return;
    }

    formError = null;
    progress = 0;
    phase = 'requesting';

    try {
      const ticket = await api.requestUpload(auctionId, { contentType: file.type, sizeBytes: file.size });

      if (!ticket.ok) {
        formError = proofErrorMessage(ticket.code, ticket.status);

        return;
      }

      phase = 'uploading';

      try {
        await uploadDirect(ticket.value, file, (fraction) => {
          progress = fraction;
        });
      } catch {
        formError = proofErrorMessage('upload_failed');

        return;
      }

      phase = 'confirming';

      const confirmed = await api.confirm(auctionId, ticket.value.key);

      if (!confirmed.ok) {
        formError = proofErrorMessage(confirmed.code, confirmed.status);

        return;
      }

      file = null;
      onSubmitted();
    } catch {
      formError = proofErrorMessage('request_failed');
    } finally {
      phase = 'idle';
    }
  }
</script>

<form class="flex flex-col gap-3" novalidate onsubmit={handleSubmit}>
  <div class="flex flex-col gap-1">
    <label for={inputId} class={LABEL_CLASS}>Photo or video</label>
    <input
      id={inputId}
      class={`${INPUT_CLASS} text-sm`}
      type="file"
      accept={PROOF_ACCEPT}
      disabled={pending}
      aria-describedby={`${inputId}-help`}
      onchange={handleFile}
    />
    <p id={`${inputId}-help`} class="text-sm text-slate-700">
      JPEG, PNG or WebP photo up to 10 MB, or MP4 or MOV video up to 150 MB. Only staff can see it.
    </p>
  </div>

  {#if phase === 'uploading'}
    <div class="flex flex-col gap-1">
      <label for={`${inputId}-progress`} class="text-sm text-slate-700">Uploading. Keep this page open.</label>
      <progress id={`${inputId}-progress`} class="w-full" value={progress} max="1"></progress>
    </div>
  {/if}

  <div role="alert">
    {#if formError != null}
      <p class={ERROR_CLASS}>{formError}</p>
    {/if}
  </div>

  <button type="submit" class={`${PRIMARY_BUTTON_CLASS} w-fit`} disabled={pending}>{buttonLabel}</button>
</form>
