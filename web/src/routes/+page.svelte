<script lang="ts">
  import Seo from '../lib/seo/Seo.svelte';
  import QuickSearch from '../lib/athlete-search/QuickSearch.svelte';
  import { authedConnectApi } from '../lib/connect/authed-connect-api.ts';
  import PayoutGateBanner from '../lib/connect/PayoutGateBanner.svelte';
  import { session } from '../lib/auth/session.svelte.ts';
  import { formatRaceDate } from '../lib/results/format-race-date.ts';
  import {
    CARD_BOLD_CLASS,
    CARD_CLASS,
    EYEBROW_CLASS,
    EYEBROW_DARK_CLASS,
    FOCUS_RING_CLASS,
    HERO_CLASS,
    LINK_CLASS,
    PRIMARY_BUTTON_ON_DARK_CLASS,
  } from '../lib/ui/ui-classes.ts';

  let { data } = $props();

  const connectApi = authedConnectApi();
  const upcomingRaces = $derived(data?.upcomingRaces ?? []);

  const STEPS = [
    {
      title: 'Race',
      body: 'Athletes enter a Hyrox race and open auctions for sponsorship space on their body, one zone at a time.',
    },
    {
      title: 'Win the auction',
      body: 'Sponsors and bidders bid on the zone they want. The winning bid takes that space on race day.',
    },
    {
      title: 'Prove sponsorship',
      body: 'After the race the athlete uploads a photo or video of the sponsor on show. Staff review it before the payout.',
    },
  ];

  const SHORTCUTS = [
    { href: '/athletes', label: 'Find athletes' },
    { href: '/results', label: 'Race results' },
    { href: '/account/entries', label: 'My race entries' },
    { href: '/account/payouts', label: 'Payouts' },
    { href: '/account/proofs', label: 'Sponsorship proof' },
    { href: '/account/floor-prices', label: 'Floor prices' },
    { href: '/account/profile', label: 'Profile' },
    { href: '/account/privacy', label: 'Privacy' },
  ];
</script>

<Seo title="Hyrox Sponsor" path="/" />

<div class="mx-auto flex max-w-3xl flex-col gap-8 p-6 text-ink">
  {#if session.status === 'authenticated'}
    <header class="{HERO_CLASS} flex flex-col gap-4">
      <p class={EYEBROW_CLASS}>Your dashboard</p>
      <h1 class="text-2xl font-black tracking-tight uppercase">
        {session.athlete == null ? 'Welcome' : `Welcome, ${session.athlete.name}`}
      </h1>
      <QuickSearch />
    </header>
    <PayoutGateBanner api={connectApi} context="home" />
    <nav aria-label="Shortcuts">
      <ul class="grid gap-2 sm:grid-cols-2">
        {#each SHORTCUTS as shortcut (shortcut.href)}
          <li>
            <a class="{CARD_CLASS} block min-h-11 font-medium {FOCUS_RING_CLASS}" href={shortcut.href}
              >{shortcut.label}</a
            >
          </li>
        {/each}
      </ul>
    </nav>
  {:else if session.status === 'anonymous'}
    <header class="{HERO_CLASS} flex flex-col gap-5">
      <p class={EYEBROW_CLASS}>Hyrox Sponsor</p>
      <h1 class="text-3xl font-black tracking-tight uppercase">Back an athlete. Own a body zone.</h1>
      <p class="max-w-xl text-base text-white/85">
        Hyrox athletes auction sponsorship space on their body for race day. Sponsors and bidders win the zones they
        want, and athletes prove the sponsorship happened.
      </p>
      <p class="flex flex-wrap items-center gap-x-6 gap-y-3">
        <a class="{PRIMARY_BUTTON_ON_DARK_CLASS} inline-flex min-h-11 items-center" href="/signup">
          Sign up as an athlete
        </a>
        <a class="text-sm font-bold text-volt {LINK_CLASS}" href="/athletes">Browse athletes to sponsor</a>
      </p>
      <QuickSearch />
    </header>

    <section class="flex flex-col gap-3" aria-labelledby="how-heading">
      <h2 id="how-heading" class="text-xl font-black tracking-tight uppercase">How it works</h2>
      <ol class="grid gap-3 sm:grid-cols-3">
        {#each STEPS as step, index (step.title)}
          <li class="{CARD_BOLD_CLASS} flex flex-col gap-2">
            <p class={EYEBROW_DARK_CLASS}>Step {index + 1}</p>
            <h3 class="text-base font-bold">{step.title}</h3>
            <p class="text-sm text-ink-soft">{step.body}</p>
          </li>
        {/each}
      </ol>
    </section>

    <section class="flex flex-col gap-3" aria-labelledby="races-heading">
      <h2 id="races-heading" class="text-xl font-black tracking-tight uppercase">Upcoming races</h2>
      {#if upcomingRaces.length === 0}
        <div class="{CARD_CLASS} flex flex-col gap-2">
          <p class="text-sm text-ink-soft">No upcoming races are listed yet. Check back soon.</p>
          <p class="text-sm"><a class={LINK_CLASS} href="/results">Browse race results</a></p>
        </div>
      {:else}
        <ul class="flex flex-col gap-2">
          {#each upcomingRaces as race (race.id)}
            <li>
              <a
                class="{CARD_CLASS} flex min-h-11 flex-col gap-0.5 hover:bg-surface-muted {FOCUS_RING_CLASS}"
                href={`/results/${encodeURIComponent(race.id)}`}
              >
                <span class="font-semibold underline">{race.name}</span>
                <span class="text-sm text-ink-soft">
                  {race.location} &middot; {formatRaceDate(race.date, race.timezone)}
                </span>
              </a>
            </li>
          {/each}
        </ul>
        <p class="text-sm"><a class={LINK_CLASS} href="/results">All races</a></p>
      {/if}
    </section>
  {:else}
    <p role="status" class="text-sm text-ink-soft">Checking session...</p>
  {/if}
</div>
