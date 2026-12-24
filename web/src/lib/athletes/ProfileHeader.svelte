<script lang="ts">
  interface Props {
    displayName: string;
  }

  let { displayName }: Props = $props();
</script>

<header class="relative overflow-hidden bg-pitch px-5 pt-8 pb-24 text-white sm:px-8 sm:pt-12 sm:pb-28">
  <div
    aria-hidden="true"
    class="absolute inset-y-0 right-0 w-2/5 opacity-30"
    style="background-image: repeating-linear-gradient(-55deg, #a3e635 0 10px, transparent 10px 24px);"
  ></div>
  <div class="relative flex flex-col gap-3">
    <p class="text-xs font-bold uppercase tracking-[0.25em] text-volt">Hyrox athlete</p>
    <h1 class="text-5xl leading-[0.95] font-black tracking-tight uppercase sm:text-7xl">{displayName}</h1>
    <p class="max-w-md text-sm text-slate-300">
      Verified race results, lifetime sponsorship and trust standing — tracked by Hyrox Sponsor.
    </p>
  </div>
</header>
