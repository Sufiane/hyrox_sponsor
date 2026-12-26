<script lang="ts">
  import { LINK_CLASS } from '../ui/ui-classes.ts';
</script>

<footer class="border-t border-line bg-surface-muted text-ink">
  <div
    class="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-6 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"
  >
    <nav aria-label="Legal">
      <ul class="flex gap-x-6">
        <li><a class="inline-flex min-h-11 items-center {LINK_CLASS}" href="/terms">Terms</a></li>
        <li><a class="inline-flex min-h-11 items-center {LINK_CLASS}" href="/privacy">Privacy</a></li>
      </ul>
    </nav>
    <p class="max-w-md text-xs text-ink-soft">
      Hyrox Sponsor is an independent marketplace and is not affiliated with HYROX or its organisers.
    </p>
  </div>
</footer>
