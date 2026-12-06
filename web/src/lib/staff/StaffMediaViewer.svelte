<script lang="ts">
  import { SECONDARY_BUTTON_CLASS } from '../auth/auth-classes.ts';
  import { staffProofErrorMessage } from './staff-proof-errors.ts';
  import type { StaffProofApi } from './staff-proof-api.ts';
  import type { ProofMediaAccess, StaffProofItem } from './staff-proof-types.ts';

  interface Props {
    item: StaffProofItem;
    api: StaffProofApi;
  }

  let { item, api }: Props = $props();

  const BYTES_PER_MB = 1_048_576;
  const REFRESH_THRESHOLD_MS = 60_000;
  const CHECK_INTERVAL_MS = 5_000;

  let media = $state<ProofMediaAccess | null>(null);
  let loadError = $state<string | null>(null);
  let loading = $state(true);
  let expired = $state(false);
  let refreshStarted = $state(false);
  let generation = 0;

  function sizeLabel(sizeBytes: number): string {
    return `${(sizeBytes / BYTES_PER_MB).toFixed(1)} MB`;
  }

  function expiresLabel(expiresAt: string): string {
    return new Date(expiresAt).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  async function loadMedia(auctionId: string, isRefetch: boolean): Promise<void> {
    const requestGeneration = ++generation;

    if (!isRefetch) {
      loading = true;
      loadError = null;
      expired = false;
      refreshStarted = false;
    }

    try {
      const result = await api.getMediaUrl(auctionId);

      if (requestGeneration !== generation) {
        return;
      }

      if (result.ok) {
        if (!result.value.url.startsWith('https://')) {
          media = null;
          loadError = staffProofErrorMessage('request_failed');
          loading = false;
          expired = false;
          refreshStarted = false;

          return;
        }

        media = result.value;
        loadError = null;
        loading = false;
        expired = false;
        refreshStarted = false;
      } else {
        loadError = staffProofErrorMessage(result.code, result.status);
        loading = false;
      }
    } catch {
      if (requestGeneration !== generation) {
        return;
      }

      loadError = staffProofErrorMessage('request_failed');
      loading = false;
    }
  }

  async function checkExpiry(): Promise<void> {
    if (media == null) {
      return;
    }

    if (loadError != null) {
      return;
    }

    const remainingMs = Date.parse(media.expiresAt) - Date.now();

    if (remainingMs <= 0) {
      expired = true;

      if (refreshStarted) {
        return;
      }

      refreshStarted = true;
      await loadMedia(item.auctionId, true);

      return;
    }

    if (remainingMs < REFRESH_THRESHOLD_MS) {
      if (refreshStarted) {
        return;
      }

      refreshStarted = true;
      await loadMedia(item.auctionId, true);
    }
  }

  function handleReload(): void {
    void loadMedia(item.auctionId, false);
  }

  $effect(() => {
    const auctionId = item.auctionId;
    const mediaKey = item.mediaKey;
    void mediaKey;

    void loadMedia(auctionId, false);

    const timer = setInterval(() => {
      void checkExpiry();
    }, CHECK_INTERVAL_MS);

    return (): void => {
      clearInterval(timer);
    };
  });
</script>

<div class="flex max-w-md flex-col gap-3">
  {#if loading && media == null && loadError == null}
    <p role="status" class="text-sm text-slate-700">Loading media...</p>
  {:else if loadError != null}
    <p role="alert" class="text-sm text-red-700">{loadError}</p>
    <div>
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={handleReload}>Reload</button>
    </div>
  {:else if expired}
    <p role="status" class="text-sm text-slate-700">Media link expired. Reloading...</p>
  {:else if media != null}
    {#if media.mediaKind === 'PHOTO'}
      <img
        src={media.url}
        alt="Sponsorship proof"
        referrerPolicy="no-referrer"
        class="max-h-96 w-full rounded border border-slate-300 object-contain"
      />
    {:else}
      <!-- svelte-ignore a11y_media_has_caption -->
      <video
        src={media.url}
        controls
        {...{ referrerpolicy: 'no-referrer' }}
        class="max-h-96 w-full rounded border border-slate-300"
      >
      </video>
    {/if}
    <div>
      <a
        href={media.url}
        download
        referrerpolicy="no-referrer"
        rel="noopener"
        class="text-sm font-medium text-slate-900 underline"
      >
        Download original
      </a>
    </div>
    <p class="text-sm text-slate-700">{item.mediaKind} · {item.contentType} · {sizeLabel(item.sizeBytes)}</p>
    <p class="text-sm text-slate-700">Link expires {expiresLabel(media.expiresAt)}</p>
  {/if}
</div>
