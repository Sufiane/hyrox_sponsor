# HYR-22 Share Button Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a share control to the public athlete profile page: native Web Share where available, otherwise a panel with copy-link, X and WhatsApp links, with pre-filled text and Open Graph tags.

**Architecture:** Pure URL and text builders in `web/src/lib/share/share-links.ts`; one `ShareButton.svelte` component; the profile route composes them. Frontend only, no backend or shared-package change, no new dependencies (so no version pins).

**Tech Stack:** SvelteKit 3, Svelte 5 runes, Tailwind 4, Vitest with Testing Library (jsdom).

**Spec:** `docs/specs/2026-12-13-hyr-22-share-button-design.md`. Assumes every decision in spec section 3. If one changes (especially OPEN Q1 copy, Q2 URL source), stop and re-plan.

## Proposed ticket split

Fits the cap; total about 800 lines including docs, so two commits/PRs.

| Slice | Content | Actor | Layer | Est. lines | Depends on |
|---|---|---|---|---|---|
| S0 | docs: this spec and plan | none | docs | ~390 | none |
| S1 | `share-links.ts`, `ShareButton.svelte`, profile page wiring and OG tags, specs | public | web | ~410 | HYR-20 W1 (#143, `hyr-20-w1`) merged or stacked under |

Estimate for S1: `share-links.ts` 35, its spec 70, `ShareButton.svelte` 95, its spec 150, page edit 25, page spec additions 35. Under the ~800 cap.

Branch: `hyr-22` for S0; S1 branch stacked on `hyr-20-w1` (for example `hyr-22-a`) until #143 merges, then rebase onto main. Rename any Conductor-named branch to the `hyr-NN` form before pushing; renaming after a PR exists closes it.

Follow-ups, each its own Linear ticket (not slices): public auction page plus auction share; `og:image`; share analytics; canonical site URL env var.

Backend work: none. Frontend work: one slice, so no parallel backend and frontend builders; dispatch `frontend-builder` only.

## Global Constraints

- Repo style: explicit return types on functions; no single-letter variable names; braces and own-line bodies for every `if`; blank line before `if`/`for`/`while`/`return`/`throw` unless first in block; no nested function declarations; no `!!`; numeric separators for literals of 5+ digits; no comments except a non-obvious why; no barrel files; `.ts` extensions in relative imports.
- Tests: nested `describe('when ...')` for each condition, `it` titles state only the outcome, shared setup in that describe's `beforeEach`.
- Conventional commits, one commit per slice: S0 `docs(share): add HYR-22 share button spec and plan`; S1 `feat(web): add share button to public athlete profile`. Co-author trailer per the session attribution. Stage and stop; do not commit before the user runs `/crit`.
- Commands from `/Users/sufianesouissi/conductor/workspaces/hyrox_sponsor/austin`. Web unit: `npm run test -w web -- <path>` or `npx vitest run` inside `web`. Typecheck: `npm run check -w web`. Final gate: `npm run verify`.
- Linear: move HYR-22 to In Progress when S1 starts, In Review only once staged.

## Preflight (before S1)

- [ ] Confirm `web/src/routes/athletes/[athleteId]/+page.svelte` exists on the working branch (it is on `hyr-20-w1` only today). If not, stack the branch on `hyr-20-w1`.
- [ ] Read `web/src/routes/athletes/[athleteId]/athlete-page.spec.ts` to copy how it renders the route and mocks `$app/state` or `page` data; reuse the same pattern in Task S1.4.
- [ ] Check `web/svelte.config.js` / adapter resolution: if the deploy target is Node, note in the PR that `ORIGIN` must be set so `page.url.origin` is correct behind a proxy.

---

## Slice S1: share button on public profile

Files:
- Create: `web/src/lib/share/share-links.ts`, `web/src/lib/share/share-links.spec.ts`
- Create: `web/src/lib/share/ShareButton.svelte`, `web/src/lib/share/ShareButton.spec.ts`
- Modify: `web/src/routes/athletes/[athleteId]/+page.svelte`
- Modify: `web/src/routes/athletes/[athleteId]/athlete-page.spec.ts`

### Task S1.1: link and text builders (TDD)

- [ ] Write `share-links.spec.ts` first. Cases (each under a `describe`):
  - `profileShareUrl('https://example.com', 'ath_1')` returns `https://example.com/athletes/ath_1`; a trailing slash on the origin gives the same result; an id containing `/` or space is encoded.
  - `profileShareText('Sam K.')` returns exactly `Sponsor Sam K.'s Hyrox race on Hyrox Sponsor. See their verified results and trust score.`
  - `xIntentUrl(text, url)` starts `https://x.com/intent/post?`, carries `text` and `url` params, and encodes `&`, `#`, spaces and emoji (parse back with `URL` and `searchParams` and assert equality, rather than string-matching).
  - `whatsappUrl(text, url)` starts `https://wa.me/?text=`, and the decoded `text` param is `text + ' ' + url`.
- [ ] Run, expect failure (module missing).
- [ ] Implement `share-links.ts` with four exported functions, explicit return types, using `URL` and `URLSearchParams` for encoding so no manual `encodeURIComponent` string concatenation. Run the spec, expect pass.

### Task S1.2: ShareButton behaviour (TDD)

Props: `{ url: string; title: string; text: string }`. Stub `navigator.share` and `navigator.clipboard` per test with `vi.stubGlobal` or by defining properties on `navigator`, restoring in `afterEach`.

- [ ] Write `ShareButton.spec.ts` with these describes:
  - `when the browser supports the Web Share API`: clicking "Share" calls `navigator.share` once with `{ title, text, url }`; the panel stays closed; `when the user dismisses the sheet (AbortError)` shows nothing extra; `when sharing fails for another reason` opens the panel.
  - `when the browser has no Web Share API`: clicking "Share" opens the panel; the panel has a read-only input whose value is `url`, a "Copy link" button, an X link and a WhatsApp link with the hrefs from `share-links.ts` and `rel="noopener noreferrer"`, `target="_blank"`; the trigger has `aria-expanded` true after click and false after a second click.
  - `when copying succeeds`: "Link copied" appears in a `role="status"` region and `clipboard.writeText` received `url`.
  - `when copying fails or the clipboard is unavailable`: the manual-copy message appears and the input remains visible.
- [ ] Run, expect failure.
- [ ] Implement `ShareButton.svelte`: `$state` for `panelOpen`, `copyState` (`idle | copied | failed`), `nativeShare` (set in `onMount` from `typeof navigator.share === 'function'`). Handlers are top-level functions in the script (no nested declarations), explicit return types `Promise<void>` / `void`. Catch parameter named `error`, check `error instanceof DOMException && error.name === 'AbortError'`. Tailwind classes consistent with existing buttons (reuse the button and link classes from `web/src/lib/auth/auth-classes.ts` if they fit). Add `sr-only` suffix text for new-tab links.
- [ ] Run spec, expect pass.

### Task S1.3: wire into the profile page

- [ ] In `+page.svelte` import `page` from `$app/state`, `ShareButton`, and the two builders. Derive `url = profileShareUrl(page.url.origin, page.params.athleteId)`, `text = profileShareText(data.displayName)`, `title = `${data.displayName} on Hyrox Sponsor``.
- [ ] Render `<ShareButton {url} {title} {text} />` directly after `ProfileHeader`.
- [ ] Add to `<svelte:head>`: `og:title` (title), `og:description` (text), `og:url` (url), `og:type` = `website`. Keep the existing `noindex` meta.

### Task S1.4: page spec

- [ ] Extend `athlete-page.spec.ts`, following the existing mocking pattern: when the profile renders, a "Share" button is present; the head contains `og:title`, `og:description`, `og:url` with the expected values; the share URL is built from the route id with no query string (set a `?division=x` query in the mocked `page.url` and assert it is absent). Run the web suite for `src/lib/share` and the route.

### Task S1.5: gate and manual check

- [ ] `npm run check -w web`, then `npm run verify`. Expect all green.
- [ ] Manual (builder, once): `npm run dev -w web` against a seeded backend; open `/athletes/<id>` in device emulation (Web Share present: native sheet opens) and in desktop Firefox (panel path: copy, X and WhatsApp links open the right prepared text). Confirm `x.com/intent/post` and `wa.me` still accept the params (planner could not verify). Report results in the PR; if a browser is not available, say so rather than claiming success.
- [ ] Stage the changes and stop. Tell the user it is staged and ready for `/crit`.

## Decisions the user must make (carry into the PR description)

1. Final share copy (spec D6 is placeholder).
2. Request origin vs `PUBLIC_SITE_URL` (default request origin).
3. Accept public-page-only placement.
4. ToS public-display copy (HYR-23 follow-up) remains a launch prerequisite; this ticket increases discoverability of profiles.
