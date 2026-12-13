<script lang="ts">
  import { SECONDARY_BUTTON_CLASS } from '../auth/auth-classes.ts';
  import { whatsappUrl, xIntentUrl } from './share-links.ts';

  interface Props {
    url: string;
    title: string;
    text: string;
  }

  type CopyState = 'idle' | 'copied' | 'failed';

  const PANEL_ID = 'share-panel';

  let { url, title, text }: Props = $props();

  let panelOpen = $state(false);
  let copyState = $state<CopyState>('idle');

  async function handleShare(): Promise<void> {
    if (panelOpen || typeof navigator.share !== 'function') {
      panelOpen = !panelOpen;

      return;
    }

    try {
      await navigator.share({ title, text, url });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }

      panelOpen = true;
    }
  }

  async function handleCopy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(url);
      copyState = 'copied';
    } catch {
      copyState = 'failed';
    }
  }

  function selectAll(event: Event): void {
    (event.currentTarget as HTMLInputElement).select();
  }
</script>

<div class="flex flex-col gap-3">
  <div>
    <button
      type="button"
      class={SECONDARY_BUTTON_CLASS}
      aria-expanded={panelOpen}
      aria-controls={PANEL_ID}
      onclick={handleShare}
    >
      Share
    </button>
  </div>

  {#if panelOpen}
    <div id={PANEL_ID} role="group" aria-label="Share this profile" class="flex flex-col gap-3">
      <input
        type="text"
        readonly
        aria-label="Profile link"
        value={url}
        onclick={selectAll}
        class="rounded border border-slate-500 px-2 py-1.5 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
      />
      <div class="flex flex-wrap items-center gap-3">
        <button type="button" class={SECONDARY_BUTTON_CLASS} onclick={handleCopy}>Copy link</button>
        <a class="text-sm underline" href={xIntentUrl(text, url)} target="_blank" rel="noopener noreferrer">
          X<span class="sr-only"> (opens in a new tab)</span>
        </a>
        <a class="text-sm underline" href={whatsappUrl(text, url)} target="_blank" rel="noopener noreferrer">
          WhatsApp<span class="sr-only"> (opens in a new tab)</span>
        </a>
      </div>
      <p role="status" class="text-sm text-slate-900">
        {#if copyState === 'copied'}
          Link copied
        {:else if copyState === 'failed'}
          Copy failed, select the link and copy it
        {/if}
      </p>
    </div>
  {/if}
</div>
