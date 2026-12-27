<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import AuthGate from '../../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../../lib/auth/session.svelte.ts';
  import DocumentUploadForm from '../../../../lib/entries/DocumentUploadForm.svelte';
  import type { UploadInput } from '../../../../lib/entries/DocumentUploadForm.svelte';
  import { API_BASE_URL, authedVerificationApi } from '../../../../lib/entries/authed-entry-api.ts';
  import { entryErrorMessage } from '../../../../lib/entries/entry-errors.ts';
  import { buildSteps, entryStatusLabel } from '../../../../lib/entries/entry-steps.ts';
  import type { UploadedDocument, VerificationView } from '../../../../lib/entries/entry-types.ts';
  import EntryStepper from '../../../../lib/entries/EntryStepper.svelte';
  import { uploadDocument } from '../../../../lib/entries/upload-document.ts';
  import VerificationStatusCard from '../../../../lib/entries/VerificationStatusCard.svelte';
  import type { ApiResult } from '../../../../lib/results/api-result.ts';
  import { authedResultSubmitApi } from '../../../../lib/results/authed-results-api.ts';
  import { divisionLabel } from '../../../../lib/results/division-label.ts';
  import { formatRaceDate } from '../../../../lib/results/format-race-date.ts';
  import type { OwnEntry } from '../../../../lib/results/results-types.ts';
  import Breadcrumbs from '../../../../lib/shell/Breadcrumbs.svelte';
  import PageHeader from '../../../../lib/shell/PageHeader.svelte';
  import {
    BADGE_BASE_CLASS,
    BADGE_SUCCESS_CLASS,
    BADGE_WARN_CLASS,
    BANNER_WARN_CLASS,
    ERROR_CLASS,
    LINK_CLASS,
    SECONDARY_BUTTON_CLASS,
  } from '../../../../lib/ui/ui-classes.ts';

  const entriesApi = authedResultSubmitApi();
  const verificationApi = authedVerificationApi();

  type LoadState = 'loading' | 'ready' | 'not_found' | 'error';

  const raceEntryId = $derived(page.params.raceEntryId ?? '');

  let loadState = $state<LoadState>('loading');
  let loadError = $state<string | null>(null);
  let entry = $state<OwnEntry | null>(null);
  let verification = $state<VerificationView | null>(null);
  let blockedCode = $state<string | null>(null);
  let statusCard = $state<{ focus: () => void } | null>(null);
  let loadedFor = '';
  let loadToken = 0;
  let refreshError = $state<string | null>(null);
  let cancelUpload: (() => void) | null = null;

  const steps = $derived(verification == null ? [] : buildSteps(raceEntryId, verification));
  const verified = $derived(verification?.verificationStatus === 'VERIFIED');
  const showForm = $derived(
    verification != null &&
      !verified &&
      blockedCode == null &&
      (!verification.hasDocument || verification.verificationStatus === 'REJECTED'),
  );
  const showReplace = $derived(
    verification != null &&
      !verified &&
      blockedCode == null &&
      verification.hasDocument &&
      verification.verificationStatus === 'PENDING',
  );

  function failLoad(code: string, status: number): void {
    loadError = entryErrorMessage(code, status);
    loadState = 'error';
  }

  async function load(): Promise<void> {
    const token = ++loadToken;
    const requestedId = raceEntryId;

    cancelUpload?.();
    loadState = 'loading';
    loadError = null;
    refreshError = null;
    blockedCode = null;
    entry = null;
    verification = null;

    try {
      const [entries, status] = await Promise.all([
        entriesApi.listOwnEntries(),
        verificationApi.getVerification(requestedId),
      ]);

      if (token !== loadToken) {
        return;
      }

      if (!status.ok && status.status === 404) {
        loadState = 'not_found';

        return;
      }

      if (!entries.ok) {
        failLoad(entries.code, entries.status);

        return;
      }

      if (!status.ok) {
        failLoad(status.code, status.status);

        return;
      }

      const found = entries.value.items.find((candidate) => candidate.raceEntryId === requestedId) ?? null;

      if (found == null) {
        loadState = 'not_found';

        return;
      }

      entry = found;
      verification = status.value;
      loadState = 'ready';
    } catch {
      if (token === loadToken) {
        failLoad('request_failed', 502);
      }
    }
  }

  function upload(input: UploadInput): Promise<ApiResult<UploadedDocument>> {
    const handle = uploadDocument({
      url: `${API_BASE_URL}/race-entries/${encodeURIComponent(raceEntryId)}/verification-document`,
      file: input.file,
      bibNumber: input.bibNumber,
      session,
      onProgress: input.onProgress,
    });

    cancelUpload = handle.cancel;

    return handle.result;
  }

  async function handleUploaded(): Promise<void> {
    const requestedId = raceEntryId;

    blockedCode = null;
    refreshError = null;
    cancelUpload = null;

    try {
      const status = await verificationApi.getVerification(requestedId);

      if (requestedId !== raceEntryId) {
        return;
      }

      if (status.ok) {
        verification = status.value;
      } else {
        refreshError = 'Your document was sent, but we could not refresh its status. Reload the page to check.';
      }
    } catch {
      if (requestedId === raceEntryId) {
        refreshError = 'Your document was sent, but we could not refresh its status. Reload the page to check.';
      }
    }

    await tick();
    statusCard?.focus();
  }

  onDestroy(() => cancelUpload?.());

  $effect(() => {
    if (session.status === 'authenticated' && loadedFor !== raceEntryId) {
      loadedFor = raceEntryId;
      void load();
    }
  });
</script>

<svelte:head>
  <title>{entry == null ? 'Race entry' : `${entry.raceName} entry`}</title>
</svelte:head>

<AuthGate {session} {goto}>
  <div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <Breadcrumbs
      items={[{ label: 'My entries', href: '/account/entries' }, { label: entry?.raceName ?? 'Race entry' }]}
    />

    {#if loadState === 'loading'}
      <p role="status" class="text-sm text-ink-soft">Loading your entry...</p>
    {:else if loadState === 'not_found'}
      <div class="flex flex-col items-start gap-3">
        <h1 class="text-lg font-semibold">We could not find that race entry</h1>
        <p class="text-sm text-ink-soft">It may belong to another account, or the link may be wrong.</p>
        <a class="{SECONDARY_BUTTON_CLASS} inline-flex min-h-11 items-center px-4 no-underline" href="/account/entries">
          Back to my entries
        </a>
      </div>
    {:else if loadState === 'error'}
      <div class="flex flex-col items-start gap-3">
        <p role="alert" class={ERROR_CLASS}>{loadError}</p>
        <button type="button" class="{SECONDARY_BUTTON_CLASS} min-h-11 px-4" onclick={load}>Try again</button>
      </div>
    {:else if entry != null && verification != null}
      <PageHeader
        eyebrow="Race entry"
        title={entry.raceName}
        subtitle="{formatRaceDate(entry.raceDate, entry.timezone)} · {divisionLabel(entry.division)}"
      >
        <p class="w-fit {BADGE_BASE_CLASS} {verified ? BADGE_SUCCESS_CLASS : BADGE_WARN_CLASS}">
          <span class="sr-only">Entry status: </span>{entryStatusLabel(verification)}
        </p>
      </PageHeader>

      <EntryStepper {steps} />

      <VerificationStatusCard {verification} bind:this={statusCard} />

      {#if refreshError != null}
        <p role="alert" class={BANNER_WARN_CLASS}>{refreshError}</p>
      {/if}

      {#if blockedCode != null}
        <p class={BANNER_WARN_CLASS}>{entryErrorMessage(blockedCode)}</p>
      {/if}

      {#if showForm}
        <DocumentUploadForm
          {upload}
          onuploaded={handleUploaded}
          onblocked={(code) => (blockedCode = code)}
          replacing={verification.verificationStatus === 'REJECTED'}
          initialBib={verification.bibNumber ?? ''}
        />
      {:else if showReplace}
        <details class="rounded border border-line p-3">
          <summary class="flex min-h-11 cursor-pointer items-center text-sm font-medium">
            Upload a different document
          </summary>
          <div class="pt-3">
            <DocumentUploadForm
              {upload}
              onuploaded={handleUploaded}
              onblocked={(code) => (blockedCode = code)}
              replacing={true}
              initialBib={verification.bibNumber ?? ''}
            />
          </div>
        </details>
      {/if}

      {#if verified}
        <a
          class="inline-flex min-h-11 w-fit items-center text-sm {LINK_CLASS}"
          href="/results/submit/{encodeURIComponent(raceEntryId)}"
        >
          {entry.resultStatus == null ? 'Add your race result' : 'Edit your race result'}
        </a>
      {/if}
    {/if}
  </div>
</AuthGate>
