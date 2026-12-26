<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import AuthGate from '../../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../../lib/auth/session.svelte.ts';
  import Breadcrumbs from '../../../../lib/shell/Breadcrumbs.svelte';
  import PageHeader from '../../../../lib/shell/PageHeader.svelte';
  import { authedResultSubmitApi } from '../../../../lib/results/authed-results-api.ts';
  import ResultSubmitForm from '../../../../lib/results/ResultSubmitForm.svelte';

  const api = authedResultSubmitApi();
</script>

<svelte:head>
  <title>Submit race result</title>
</svelte:head>

<AuthGate {session} {goto}>
  <div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <Breadcrumbs items={[{ label: 'My entries', href: '/account/entries' }, { label: 'Race result' }]} />
    <PageHeader
      eyebrow="Your account"
      title="Your race result"
      subtitle="Enter your finish time and a photo of the finish clock. Staff review every result. Until then it shows as unverified."
    />

    {#key page.params.raceEntryId}
      <ResultSubmitForm raceEntryId={page.params.raceEntryId ?? ''} {api} />
    {/key}
  </div>
</AuthGate>
