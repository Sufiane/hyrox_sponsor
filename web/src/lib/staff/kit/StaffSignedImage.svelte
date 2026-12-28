<script lang="ts">
  import type { ApiResult } from '../../results/api-result.ts';
  import { ERROR_CLASS, SECONDARY_BUTTON_CLASS } from '../../ui/ui-classes.ts';

  interface SignedImage {
    url: string;
    expiresAt: string;
  }

  interface Props {
    load: () => Promise<ApiResult<SignedImage>>;
    alt: string;
  }

  let { load, alt }: Props = $props();

  const REFRESH_THRESHOLD_MS = 60_000;
  const CHECK_INTERVAL_MS = 5_000;
  const MAX_REFRESH_FAILURES = 2;
  const LOAD_ERROR = 'The image could not be loaded.';

  let image = $state<SignedImage | null>(null);
  let loadError = $state<string | null>(null);
  let loading = $state(true);
  let broken = $state(false);
  let refreshStarted = false;
  let refreshFailures = 0;
  let refreshStopped = $state(false);
  let generation = 0;

  function recordRefreshFailure(): void {
    refreshFailures += 1;

    if (refreshFailures >= MAX_REFRESH_FAILURES) {
      refreshStopped = true;
    }
  }

  async function fetchImage(isRefetch: boolean): Promise<void> {
    const requestGeneration = ++generation;

    if (!isRefetch) {
      refreshFailures = 0;
      refreshStopped = false;
      loading = true;
      loadError = null;
      broken = false;
    }

    refreshStarted = true;

    try {
      const result = await load();

      if (requestGeneration !== generation) {
        return;
      }

      if (result.ok && result.value.url.startsWith('https://')) {
        image = result.value;
        loadError = null;
        broken = false;
        refreshFailures = 0;
      } else if (isRefetch) {
        recordRefreshFailure();
      } else {
        image = null;
        loadError = LOAD_ERROR;
      }
    } catch {
      if (requestGeneration === generation) {
        if (isRefetch) {
          recordRefreshFailure();
        } else {
          loadError = LOAD_ERROR;
        }
      }
    }

    if (requestGeneration === generation) {
      loading = false;
      refreshStarted = false;
    }
  }

  function checkExpiry(): void {
    if (image == null || refreshStarted || refreshStopped) {
      return;
    }

    if (Date.parse(image.expiresAt) - Date.now() < REFRESH_THRESHOLD_MS) {
      void fetchImage(true);
    }
  }

  $effect(() => {
    void fetchImage(false);

    const timer = setInterval(checkExpiry, CHECK_INTERVAL_MS);

    return (): void => {
      clearInterval(timer);
    };
  });
</script>

<div class="flex flex-col gap-2">
  {#if loading && image == null}
    <p role="status" class="text-sm text-ink-soft">Loading image...</p>
  {:else if loadError != null}
    <p role="alert" class={ERROR_CLASS}>{loadError}</p>
    <div>
      <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={() => void fetchImage(false)}>Reload</button>
    </div>
  {:else if image != null}
    {#if broken}
      <p role="status" class="text-sm text-ink-soft">The image could not be displayed. Use Open original.</p>
    {:else}
      <img
        src={image.url}
        {alt}
        referrerpolicy="no-referrer"
        class="max-h-96 w-full rounded border border-line object-contain"
        onerror={() => (broken = true)}
      />
    {/if}
    <div>
      <a
        href={image.url}
        target="_blank"
        rel="noopener noreferrer"
        referrerpolicy="no-referrer"
        class="text-sm font-medium text-ink underline"
      >
        Open original
      </a>
      {#if refreshStopped}
        <button type="button" class={`${SECONDARY_BUTTON_CLASS} ml-2`} onclick={() => void fetchImage(false)}>
          Reload
        </button>
      {/if}
    </div>
  {/if}
</div>
