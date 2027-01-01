<script lang="ts">
  import type { ApiResult } from '../results/api-result.ts';
  import {
    BANNER_DANGER_CLASS,
    BANNER_SUCCESS_CLASS,
    CARD_CLASS,
    HINT_CLASS,
    PAGE_SUB_CLASS,
    PRIMARY_BUTTON_CLASS,
  } from '../ui/ui-classes.ts';
  import { privacyErrorMessage } from './privacy-errors.ts';

  interface Props {
    onexport: () => Promise<ApiResult<undefined>>;
  }

  let { onexport }: Props = $props();

  let busy = $state(false);
  let succeeded = $state(false);
  let failure = $state<string | null>(null);

  async function download(): Promise<void> {
    busy = true;
    succeeded = false;
    failure = null;

    const result = await onexport();

    busy = false;

    if (result.ok) {
      succeeded = true;

      return;
    }

    failure = privacyErrorMessage(result.code, result.status);
  }
</script>

<section class="{CARD_CLASS} flex flex-col gap-3" aria-labelledby="export-heading">
  <h2 id="export-heading" class="text-lg font-black tracking-tight uppercase">Download your data</h2>
  <p class={PAGE_SUB_CLASS}>
    Get a copy of the personal data we hold about you as a JSON file. It can take a few seconds to prepare.
  </p>
  <div class="flex flex-col items-start gap-3">
    <button class="{PRIMARY_BUTTON_CLASS} min-h-11" type="button" disabled={busy} onclick={() => void download()}>
      {busy ? 'Preparing...' : 'Download my data'}
    </button>
    <p class={HINT_CLASS}>The file contains personal details. Store it somewhere safe.</p>
  </div>
  <div aria-live="polite">
    {#if busy}
      <p role="status" class={HINT_CLASS}>Preparing your export...</p>
    {:else if succeeded}
      <p role="status" class={BANNER_SUCCESS_CLASS}>Your export was downloaded.</p>
    {/if}
  </div>
  {#if failure != null}
    <p role="alert" class={BANNER_DANGER_CLASS}>{failure}</p>
  {/if}
</section>
