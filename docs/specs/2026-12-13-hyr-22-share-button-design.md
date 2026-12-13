# HYR-22 Share Button Design

Status: draft for coordinator review. The ticket has no description; every decision below is the planner's judgment unless marked OPEN. Milestone: M5 Public and Growth.

## 1. Goal

A share control on the public athlete profile page that lets a visitor (typically the athlete) send the profile link with pre-filled text through the native share sheet, or, where that is unavailable, copy the link or open X or WhatsApp with the text prepared.

Out of scope: sharing an auction link (no public auction page exists, see section 2), analytics or tracking parameters, a share button on `/account/profile`, per-network SDK widgets, share-count display, generated preview images, localisation.

## 2. Existing pieces (verified in repo)

- The public profile page `/athletes/[athleteId]` (HYR-20) is NOT on this branch. It lives on stacked PRs: `hyr-20` (#140, merged docs), `hyr-20-b1` (#141), `hyr-20-b2` (#142), `hyr-20-w1` (#143, web page, open). This ticket's web slice must be stacked on `hyr-20-w1` or wait for #143 to merge.
- On `hyr-20-w1` the page (`web/src/routes/athletes/[athleteId]/+page.svelte`) renders `ProfileHeader`, `SponsorshipTotal`, `RaceHistoryList`, sets `<meta name="robots" content="noindex">` and the title `{displayName} on Hyrox Sponsor`. The loader data has `displayName`, `trust`, `lifetimeSponsorshipCents`, `entries`. It deliberately does not echo the athlete id (HYR-20 D4), so the id comes from the route param.
- `/account/profile` on `hyr-20-w1` already has a "View public profile" link built from `session.athlete.id` (HYR-20 D12). HYR-20 names HYR-22 as the share UI that builds on it.
- No public auction page: the backend exposes only `POST /auctions/:auctionId/bids` under `src/bids`, and `web/src/routes` has no auction route. Auction sharing therefore has nothing to link to.
- Web has no i18n library, no analytics and no share helper. Components live in `web/src/lib/<feature>/`, use Tailwind, Svelte 5 runes, `.ts` import extensions, and Vitest plus Testing Library specs next to the component.
- `VITE_API_BASE_URL` is the only web env var for the backend; the backend has `WEB_BASE_URL` (used for emails), not needed here.

## 3. Decisions

| # | Decision | Reason |
|---|---|---|
| D1 | Frontend only. No backend, schema, shared-package or contract change. | The page already has everything the share text needs (`displayName`, route id). |
| D2 | Scope is profile share only. Auction share is a follow-up ticket that first needs a public auction page. | No public auction page exists. The component takes `url`, `title`, `text` props so the follow-up reuses it unchanged. |
| D3 | One `ShareButton` component. Click behaviour: if `navigator.share` is a function, call it with `{ title, text, url }`; a user cancel (`AbortError`) is silent; any other error opens the fallback panel. Otherwise click toggles the fallback panel. | Native sheet is the best mobile experience (covers WhatsApp, X, Messages, etc.). The fallback is what desktop browsers without Web Share get. Feature detection happens after mount so server-rendered markup and first client render match. |
| D4 | Fallback panel: read-only input with the URL, a "Copy link" button, an "X" link and a "WhatsApp" link. Copy uses `navigator.clipboard.writeText`; success shows "Link copied" in a `role="status"` region; failure shows "Copy failed, select the link and copy it" and the read-only input stays visible for manual copy. | No third-party scripts, no SDKs, no cookies. Plain anchors with `target="_blank"` and `rel="noopener noreferrer"`. |
| D5 | Absolute URL comes from the request, not an env var: `new URL('/athletes/' + encodeURIComponent(page.params.athleteId), page.url.origin)`. Query string and hash are dropped. | The page is SSR and the origin is always correct for the host serving it, including preview deploys. A `PUBLIC_SITE_URL` env var adds a deploy prerequisite for no gain unless production is served under several hostnames. OPEN Q2. |
| D6 | Pre-filled text (placeholder copy, needs user approval): `Sponsor {displayName}'s Hyrox race on Hyrox Sponsor. See their verified results and trust score.` The URL is passed separately (Web Share `url`, X `url` param) or appended after a space (WhatsApp, which has only a `text` param). Native `title` is `{displayName} on Hyrox Sponsor` (same as the page title). OPEN Q1. | `displayName` is already the public "First L." form (HYR-20 D3), so sharing never exposes more than the page. The text states no trust number or amount, so it cannot go stale or mislead. |
| D7 | Network links: `https://x.com/intent/post?text=<enc text>&url=<enc url>` and `https://wa.me/?text=<enc text + space + url>`. Built by pure functions in `share-links.ts`. The builder must confirm both endpoints still work (planner could not browse). | Documented public share intents, no API keys. |
| D8 | Add Open Graph tags to the profile page head: `og:title`, `og:description` (the share text without the name prefix is not needed; reuse D6 text), `og:url`, `og:type=website`. No `og:image`. | A pasted link unfurls into a card in WhatsApp, X, iMessage and Slack; without tags the share looks bare. `noindex` stops search indexing but not unfurling. Uses only fields already public on the page. Image is a follow-up. |
| D9 | Button sits under the `ProfileHeader` on the public page, visible to every visitor (not only the owner). Not added to `/account/profile`, which already links to the public page. | The page is public and unauthenticated, so there is no cheap, reliable "is owner" signal and sponsors sharing an athlete is desirable. Avoids coupling to the session. OPEN Q3. |
| D10 | No analytics, no `utm_*` parameters, no click logging. | Nothing in the web app tracks today; adding it is a privacy and consent decision (ToS, cookie notice) that belongs to its own ticket. |
| D11 | English literals inline, like every other web component. No i18n scaffolding. | No i18n infrastructure exists. |
| D12 | Accessibility: the trigger is a real `<button>` with `aria-expanded` and `aria-controls` when it controls the panel; the panel is a labelled group; copy feedback in `role="status"`; links announce they open a new tab via visible text "X (opens in a new tab)" in an `sr-only` span. | Matches the repo's accessible-by-default component specs (TrustBadge meter, etc.). |

## 4. Architecture

All under `web/src/lib/share/`, plus a small edit to the profile route.

- `share-links.ts`: pure functions. `profileShareUrl(origin, athleteId)`, `profileShareText(displayName)`, `xIntentUrl(text, url)`, `whatsappUrl(text, url)`. No DOM access.
- `ShareButton.svelte`: props `{ url: string; title: string; text: string }`. Owns the native-share vs fallback behaviour, copy feedback and panel state.
- `web/src/routes/athletes/[athleteId]/+page.svelte` (from HYR-20 W1): compute url and text from `page` (`$app/state`) and `data.displayName`, render `<ShareButton>` under the header, add OG tags.

Data flow: page computes `url`, `text`, `title` -> `ShareButton` -> either `navigator.share` or panel with anchors from `share-links.ts`. No network calls from our code, no state outside the component.

## 5. Error handling and edge cases

- `navigator.share` absent: panel path. Present but rejects with `AbortError`: ignore. Rejects otherwise (for example `NotAllowedError`): open panel.
- `navigator.clipboard` absent (non-secure context, old browser) or rejects: show the manual-copy message; the read-only input stays selectable. The input is clicked-to-select.
- Pop-up blockers: the X and WhatsApp links are plain anchors from a user click, so they are not blocked.
- Display names with `&`, `#`, emoji or spaces: all values pass through `encodeURIComponent`; specs cover them.
- Athlete id in the path is encoded; query and hash of the visited URL are never shared.
- SSR: the component renders the button in a collapsed state; native-share detection runs in `onMount`, so no hydration mismatch. Without JS the button does nothing (accepted; the URL is in the address bar).
- Production origin behind a proxy: the origin is whatever SvelteKit derives for the request. With `adapter-auto` resolving to a Node target, the deploy must set `ORIGIN`; builder to note this in the PR if the adapter resolves to Node.

## 6. Testing

- `share-links.spec.ts`: exact URLs for a normal name; encoding for `&`, `#`, spaces and emoji; origin with and without trailing slash; id encoding.
- `ShareButton.spec.ts`, nested `describe('when ...')`: share API present (called with title, text, url; `AbortError` silent; other error opens panel); share API absent (click opens panel with input value, X and WhatsApp hrefs and `rel`); clipboard success shows "Link copied"; clipboard failure shows the manual message; `aria-expanded` toggles; unsupported-then-supported detection happens after mount. `navigator.share` and `navigator.clipboard` are stubbed per test.
- Page spec (extend `athlete-page.spec.ts` from HYR-20 W1): share button renders, OG meta tags present, URL uses the route id and drops the query. Mock `$app/state` the way existing route specs do; builder checks that spec's pattern first.
- Not browser-verified by the planner. Builder runs the page once in a real mobile browser (or device emulation with Web Share) and once in desktop Firefox (no Web Share on most platforms) to confirm both paths.

## 7. OPEN questions (planner picked a default; coordinator or user can overturn)

1. Share copy: default in D6 is placeholder. The user should approve or supply final wording (and whether to include the trust score).
2. Absolute URL: default is request origin (D5). Choose `PUBLIC_SITE_URL` instead only if production will be reachable under several hostnames and links must be canonical.
3. Placement: public page only (D9). Alternative: also a share control on `/account/profile`, which needs `displayName` masking logic duplicated on the client or an extra field from the API (would make this a backend ticket). Not recommended.
4. Launch risk, not a design choice: HYR-23 ToS copy is placeholder and HYR-21 follow-up says the ToS does not yet state that results are public. A share button makes the profile more discoverable. The lawyer-reviewed ToS sentence remains a launch prerequisite.
5. X endpoint: `x.com/intent/post` assumed current (D7); builder confirms.

## 8. Follow-ups (separate tickets, not slices)

- Public auction page and auction share (reuses `ShareButton`).
- `og:image` (generated card with name and trust band).
- Share analytics, once a consent and tracking policy exists.
- Canonical site URL env var if the multi-hostname case materialises.
