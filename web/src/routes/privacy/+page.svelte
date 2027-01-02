<script lang="ts">
  import Seo from '../../lib/seo/Seo.svelte';
  import { PRIVACY_DRAFT_NOTICE, PRIVACY_PARAGRAPHS, PRIVACY_TITLE } from '../../lib/legal/privacy.ts';
  import PageHeader from '../../lib/shell/PageHeader.svelte';
  import { BANNER_WARN_CLASS, LINK_CLASS } from '../../lib/ui/ui-classes.ts';
</script>

<Seo title={PRIVACY_TITLE} description="How Hyrox Sponsor handles your personal data." path="/privacy" noindex />

<div class="mx-auto flex max-w-2xl flex-col gap-6 p-6 pb-16">
  <PageHeader eyebrow="Legal" title={PRIVACY_TITLE} />
  <p role="note" class={BANNER_WARN_CLASS}>{PRIVACY_DRAFT_NOTICE}</p>
  {#each PRIVACY_PARAGRAPHS as paragraph}
    <p class="text-base leading-relaxed text-ink">{paragraph}</p>
  {/each}
  <p class="text-sm"><a class={LINK_CLASS} href="/terms">Read the Terms of Service</a></p>
</div>
