<script lang="ts">
  import { goto } from '$app/navigation';
  import AuthGate from '../../../lib/auth/AuthGate.svelte';
  import { session } from '../../../lib/auth/session.svelte.ts';
  import { authedPrivacyApi } from '../../../lib/privacy/authed-privacy-api.ts';
  import ExportCard from '../../../lib/privacy/ExportCard.svelte';
  import { runExport } from '../../../lib/privacy/run-export.ts';
  import PageHeader from '../../../lib/shell/PageHeader.svelte';

  const api = authedPrivacyApi();
</script>

<svelte:head>
  <title>Privacy</title>
</svelte:head>

<AuthGate {session} {goto}>
  <div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">
    <PageHeader
      eyebrow="Your account"
      title="Privacy"
      subtitle="See what we hold about you and take a copy with you."
    />

    <ExportCard onexport={() => runExport(() => api.exportData(), 'hyrox-sponsor-athlete-export.json')} />
  </div>
</AuthGate>
