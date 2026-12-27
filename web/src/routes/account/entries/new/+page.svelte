<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../../lib/auth/session.svelte.ts';
  import { API_BASE_URL, authedEntryApi } from '../../../../lib/entries/authed-entry-api.ts';
  import type { LoggedEntry, LogEntryInput } from '../../../../lib/entries/entry-types.ts';
  import LogEntryForm from '../../../../lib/entries/LogEntryForm.svelte';
  import type { ApiResult } from '../../../../lib/results/api-result.ts';
  import { createResultsApi } from '../../../../lib/results/results-api.ts';
  import type { PublicRaceListItem } from '../../../../lib/results/results-types.ts';
  import Breadcrumbs from '../../../../lib/shell/Breadcrumbs.svelte';
  import PageHeader from '../../../../lib/shell/PageHeader.svelte';

  const entryApi = authedEntryApi();
  const resultsApi = createResultsApi({ baseUrl: API_BASE_URL });

  let races = $state<PublicRaceListItem[]>([]);
  let nextCursor = $state<string | null>(null);
  let catalogueLoading = $state(true);
  let catalogueError = $state<string | null>(null);
  let started = false;

  async function loadRaces(cursor?: string): Promise<void> {
    catalogueLoading = true;
    catalogueError = null;

    const result = await resultsApi.listRaces(cursor);

    if (result.ok) {
      races = cursor == null ? result.value.items : [...races, ...result.value.items];
      nextCursor = result.value.nextCursor;
    } else {
      catalogueError = 'We could not load the race list. You can try again or add your race yourself.';
    }

    catalogueLoading = false;
  }

  function loadMore(): void {
    if (nextCursor != null) {
      void loadRaces(nextCursor);
    }
  }

  async function submitEntry(input: LogEntryInput): Promise<ApiResult<LoggedEntry>> {
    const athleteId = session.athlete?.id;

    if (athleteId == null) {
      return { ok: false, status: 401, code: 'not_authenticated' };
    }

    return entryApi.logRace(athleteId, input);
  }

  function handleLogged(raceEntryId: string): void {
    void goto(`/account/entries/${encodeURIComponent(raceEntryId)}`);
  }

  $effect(() => {
    if (session.status === 'authenticated' && !started) {
      started = true;
      void loadRaces();
    }
  });
</script>

<svelte:head>
  <title>Add a race</title>
</svelte:head>

<AuthGate {session} {goto}>
  <div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <Breadcrumbs items={[{ label: 'My entries', href: '/account/entries' }, { label: 'Add race' }]} />
    <PageHeader
      eyebrow="Your account"
      title="Add a race"
      subtitle="Tell us which race you are entering. Next you will upload your bib or entry confirmation so staff can verify it."
    />

    <LogEntryForm
      {races}
      hasMore={nextCursor != null}
      {catalogueLoading}
      {catalogueError}
      onloadmore={loadMore}
      onretry={() => void loadRaces()}
      {submitEntry}
      onlogged={handleLogged}
    />
  </div>
</AuthGate>
