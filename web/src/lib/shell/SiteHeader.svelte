<script lang="ts">
  import LogoutButton from '../auth/LogoutButton.svelte';
  import type { Session } from '../auth/session.svelte.ts';
  import type { StaffSession } from '../staff/staff-session.svelte.ts';
  import { NAV_CTA_CLASS, NAV_LINK_CLASS, SECONDARY_BUTTON_CLASS, FOCUS_RING_ON_DARK_CLASS } from '../ui/ui-classes.ts';
  import { homeHref, isActive, navGroups } from './nav-model.ts';
  import type { NavLink, NavMode } from './nav-model.ts';

  interface Props {
    mode: NavMode;
    pathname: string;
    session: Session;
    staffSession: StaffSession;
    goto: (url: string) => void | Promise<void>;
  }

  let { mode, pathname, session, staffSession, goto }: Props = $props();

  let open = $state(false);
  let menuButton = $state<HTMLButtonElement | null>(null);

  const groups = $derived(navGroups(mode));
  const hasMenu = $derived(groups.length > 0);

  $effect(() => {
    void pathname;
    open = false;
  });

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !open) {
      return;
    }

    open = false;
    menuButton?.focus();
  }

  function handleNavClick(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest('a') != null) {
      open = false;
    }
  }

  async function logoutStaff(): Promise<void> {
    await staffSession.logout();
    await goto('/staff/login');
  }

  function linkClass(link: NavLink): string {
    return link.emphasis === true ? NAV_CTA_CLASS : NAV_LINK_CLASS;
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<header class="bg-pitch text-white">
  <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 px-4 sm:px-6">
    <a
      class="inline-flex min-h-11 items-center text-base font-black tracking-tight uppercase {FOCUS_RING_ON_DARK_CLASS}"
      href={homeHref(mode)}
    >
      Hyrox <span class="ml-1 text-volt">Sponsor</span>
      {#if mode === 'staff'}
        <span class="ml-2 rounded bg-carbon px-2 py-0.5 text-xs tracking-widest text-white">Staff</span>
      {/if}
    </a>

    {#if hasMenu}
      <button
        type="button"
        bind:this={menuButton}
        class="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded border border-white/40 px-3 text-sm font-bold uppercase md:hidden {FOCUS_RING_ON_DARK_CLASS}"
        aria-expanded={open}
        aria-controls="site-nav"
        onclick={() => (open = !open)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" class="size-5" fill="none" stroke="currentColor" stroke-width="2">
          {#if open}
            <path d="M6 6l12 12M18 6L6 18" />
          {:else}
            <path d="M4 7h16M4 12h16M4 17h16" />
          {/if}
        </svg>
        Menu
      </button>

      <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
      <nav
        id="site-nav"
        aria-label={mode === 'staff' ? 'Staff' : 'Main'}
        class="{open
          ? 'flex'
          : 'hidden'} w-full flex-col pb-3 md:flex md:w-auto md:flex-row md:flex-wrap md:items-center md:gap-x-1 md:pb-0"
        onclick={handleNavClick}
      >
        {#each groups as group, index (index)}
          <ul
            class="flex flex-col md:flex-row md:items-center md:gap-x-1 {index > 0
              ? 'mt-2 border-t border-white/20 pt-2 md:mt-0 md:ml-2 md:border-t-0 md:border-l md:pt-0 md:pl-3'
              : ''}"
          >
            {#each group as link (link.href)}
              <li>
                <a class={linkClass(link)} href={link.href} aria-current={isActive(pathname, link) ? 'page' : undefined}
                  >{link.label}</a
                >
              </li>
            {/each}
          </ul>
        {/each}

        {#if mode === 'athlete'}
          <div
            class="mt-2 flex items-center gap-3 border-t border-white/20 px-3 pt-3 md:mt-0 md:ml-2 md:border-t-0 md:pt-0"
          >
            {#if session.athlete != null}
              <span class="text-sm text-white/80">{session.athlete.name}</span>
            {/if}
            <LogoutButton {session} class="min-h-11" onloggedout={() => void goto('/')} />
          </div>
        {:else if mode === 'staff'}
          <div
            class="mt-2 flex items-center gap-3 border-t border-white/20 px-3 pt-3 md:mt-0 md:ml-2 md:border-t-0 md:pt-0"
          >
            {#if staffSession.staff != null}
              <span class="text-sm text-white/80">{staffSession.staff.name}</span>
            {/if}
            <button type="button" class="{SECONDARY_BUTTON_CLASS} min-h-11" onclick={logoutStaff}>Log out</button>
          </div>
        {/if}
      </nav>
    {/if}
  </div>
</header>
