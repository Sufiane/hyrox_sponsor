import { a as ensure_array_like, d as attr, f as clsx, i as derived, m as escape_html, o as head, t as attr_class } from "../../../../chunks/server2.js";
import { t as page } from "../../../../chunks/state.js";
import { b as STAT_TILE_CLASS, m as LINK_CLASS, v as SECONDARY_BUTTON_CLASS } from "../../../../chunks/ui-classes.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { n as divisionLabel, t as formatFinishTime } from "../../../../chunks/format-finish-time.js";
import { t as TrustBadge } from "../../../../chunks/TrustBadge.js";
import { t as BodyZoneSpotlight } from "../../../../chunks/BodyZoneSpotlight.js";
//#region src/lib/athletes/ProfileHeader.svelte
function ProfileHeader($$renderer, $$props) {
	let { displayName } = $$props;
	$$renderer.push(`<header class="relative overflow-hidden bg-pitch px-5 pt-8 pb-24 text-white sm:px-8 sm:pt-12 sm:pb-28"><div aria-hidden="true" class="absolute inset-y-0 right-0 w-2/5 opacity-30" style="background-image: repeating-linear-gradient(-55deg, #a3e635 0 10px, transparent 10px 24px);"></div> <div class="relative flex flex-col gap-3"><p class="text-xs font-bold uppercase tracking-[0.25em] text-volt">Hyrox athlete</p> <h1 class="text-5xl leading-[0.95] font-black tracking-tight uppercase sm:text-7xl">${escape_html(displayName)}</h1> <p class="max-w-md text-sm text-white/80">Verified race results, lifetime sponsorship and trust standing — tracked by Hyrox Sponsor.</p></div></header>`);
}
//#endregion
//#region src/lib/athletes/format-dollars.ts
var CENTS_PER_DOLLAR = 100;
var FORMATTER = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
	maximumFractionDigits: 0
});
function formatDollars(cents) {
	return FORMATTER.format(Math.floor(cents / CENTS_PER_DOLLAR));
}
function hasWholeDollars(cents) {
	return cents >= CENTS_PER_DOLLAR;
}
//#endregion
//#region src/lib/athletes/ProfileStats.svelte
function ProfileStats($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const TILE_CLASS = STAT_TILE_CLASS;
		const LABEL_CLASS = "text-[10px] font-bold uppercase tracking-widest text-ink-soft sm:text-xs";
		let { cents, racesListed, racesTruncated, score, band } = $$props;
		const sponsored = derived(() => hasWholeDollars(cents));
		const racesValue = derived(() => racesTruncated ? `${racesListed}+` : String(racesListed));
		$$renderer.push(`<section aria-label="Athlete stats" class="relative z-10 mx-3 -mt-14 grid grid-cols-3 gap-3 sm:mx-6 sm:gap-4"><div${attr_class(clsx(TILE_CLASS))}><p${attr_class(clsx(LABEL_CLASS))}>Lifetime sponsored</p> `);
		if (sponsored()) $$renderer.push(`<!--[0--><p class="text-xl font-black tabular-nums text-ink sm:text-4xl mt-1">${escape_html(formatDollars(cents))}</p> <p class="mt-1 text-xs text-ink-soft sm:text-sm">sponsored to date</p>`);
		else $$renderer.push(`<!--[-1--><p class="text-xl font-black tabular-nums text-ink sm:text-4xl mt-1">—</p> <p class="mt-1 text-xs text-ink-soft sm:text-sm">No sponsorships yet</p>`);
		$$renderer.push(`<!--]--></div> <div${attr_class(clsx(TILE_CLASS))}><p${attr_class(clsx(LABEL_CLASS))}>Races listed</p> <p class="text-xl font-black tabular-nums text-ink sm:text-4xl mt-1">${escape_html(racesValue())}</p> <p class="mt-1 text-xs text-ink-soft sm:text-sm">verified bib entries</p></div> <div${attr_class(clsx(TILE_CLASS))}><p${attr_class(clsx(LABEL_CLASS))}>Trust score</p> <div class="mt-1 [&amp;_p]:flex-wrap">`);
		TrustBadge($$renderer, {
			score,
			band,
			compact: true
		});
		$$renderer.push(`<!----></div></div></section>`);
	});
}
//#endregion
//#region src/lib/athletes/RaceHistoryList.svelte
function RaceHistoryList($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { entries, truncated, now = /* @__PURE__ */ new Date() } = $$props;
		function raceHref(entry) {
			return `/results/${encodeURIComponent(entry.raceId)}?division=${encodeURIComponent(entry.division)}`;
		}
		function isUpcoming(entry) {
			return entry.result == null && new Date(entry.date).getTime() > now.getTime();
		}
		if (entries.length === 0) $$renderer.push(`<!--[0--><p class="border-2 border-dashed border-line-strong bg-surface p-4 text-sm text-ink-soft">No races listed yet.</p>`);
		else {
			$$renderer.push(`<!--[-1--><ul class="flex flex-col gap-3"><!--[-->`);
			const each_array = ensure_array_like(entries);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let entry = each_array[$$index];
				$$renderer.push(`<li class="group border-2 border-ink bg-surface p-4 transition-transform duration-150 motion-safe:hover:-translate-y-0.5"><div class="flex flex-wrap items-start justify-between gap-3"><span class="flex min-w-0 flex-col gap-0.5"><a class="text-lg font-bold text-ink underline decoration-volt decoration-4 underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark"${attr("href", raceHref(entry))}>${escape_html(entry.raceName)}</a> <span class="text-sm text-ink-soft">${escape_html(entry.location)} · ${escape_html(formatRaceDate(entry.date, entry.timezone))} · ${escape_html(divisionLabel(entry.division))}</span></span> <span class="flex flex-col items-end gap-1">`);
				if (entry.result == null) {
					$$renderer.push("<!--[0-->");
					if (isUpcoming(entry)) $$renderer.push(`<!--[0--><span class="bg-volt px-2 py-0.5 text-xs font-black tracking-wide text-pitch uppercase">Upcoming</span>`);
					else $$renderer.push(`<!--[-1--><span class="bg-line px-2 py-0.5 text-xs font-bold text-ink">No result yet</span>`);
					$$renderer.push(`<!--]-->`);
				} else {
					$$renderer.push(`<!--[-1--><span class="text-2xl leading-none font-black tabular-nums text-ink">${escape_html(formatFinishTime(entry.result.finishTimeSeconds))}</span> `);
					if (entry.result.verified) $$renderer.push(`<!--[0--><span class="bg-success-strong px-2 py-0.5 text-xs font-bold text-white">Verified</span>`);
					else $$renderer.push(`<!--[-1--><span class="bg-alert-bg px-2 py-0.5 text-xs font-bold text-ink">Unverified</span>`);
					$$renderer.push(`<!--]-->`);
				}
				$$renderer.push(`<!--]--></span></div></li>`);
			}
			$$renderer.push(`<!--]--></ul>`);
		}
		$$renderer.push(`<!--]--> `);
		if (truncated) $$renderer.push(`<!--[0--><p class="mt-3 text-sm text-ink-soft">Showing the ${escape_html(entries.length)} most recent races</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/lib/athletes/SponsorCta.svelte
function SponsorCta($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const STEPS = [
			"Athletes list body-zone space for an upcoming race",
			"Sponsors bid in a timed auction for one zone",
			"Payment is held in escrow until staff accept race proof"
		];
		let { displayName, nextRace } = $$props;
		const ctaHref = derived(() => nextRace == null ? "/results" : `/results/${encodeURIComponent(nextRace.raceId)}?division=${encodeURIComponent(nextRace.division)}`);
		const ctaLabel = derived(() => nextRace == null ? "Browse all races" : `See ${nextRace.raceName} — next race`);
		$$renderer.push(`<section aria-labelledby="sponsor-heading" class="bg-volt p-5 text-pitch sm:p-8"><div class="grid items-center gap-6 md:grid-cols-2"><div class="flex flex-col gap-4"><h2 id="sponsor-heading" class="text-3xl leading-none font-black tracking-tight uppercase sm:text-4xl">Sponsor ${escape_html(displayName)}</h2> <ol class="flex flex-col gap-2 text-sm font-medium"><!--[-->`);
		const each_array = ensure_array_like(STEPS);
		for (let index = 0, $$length = each_array.length; index < $$length; index++) {
			let step = each_array[index];
			$$renderer.push(`<li class="flex items-baseline gap-2"><span class="bg-pitch px-1.5 py-0.5 text-xs font-black text-volt">${escape_html(index + 1)}</span> <span>${escape_html(step)}</span></li>`);
		}
		$$renderer.push(`<!--]--></ol> <div class="flex flex-wrap items-center gap-4"><a${attr("href", ctaHref())} class="bg-pitch px-5 py-3 text-sm font-bold text-volt focus-visible:ring-2 focus-visible:ring-pitch focus-visible:ring-offset-2 focus-visible:ring-offset-volt focus-visible:outline-none">${escape_html(ctaLabel())}</a> `);
		if (nextRace != null) $$renderer.push(`<!--[0--><a class="text-sm font-bold underline underline-offset-4" href="/results">All races</a>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div></div> <div class="bg-pitch p-4 sm:p-5">`);
		BodyZoneSpotlight($$renderer, {});
		$$renderer.push(`<!----> <p class="mt-3 text-center text-xs text-white/80">Nine body zones sponsors bid on, per race. Tap a zone or drag to turn. Availability varies by race.</p></div></div></section>`);
	});
}
//#endregion
//#region src/lib/share/share-links.ts
function profileShareUrl(origin, athleteId) {
	return new URL(`/athletes/${encodeURIComponent(athleteId)}`, origin).toString();
}
function profileShareText(displayName) {
	return `Sponsor ${displayName}'s Hyrox race on Hyrox Sponsor. See their verified results and trust score.`;
}
//#endregion
//#region src/lib/share/ShareButton.svelte
function ShareButton($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const PANEL_ID = "share-panel";
		let { url, title, text } = $$props;
		$$renderer.push(`<div class="flex flex-col gap-3"><div><button type="button"${attr_class(clsx(SECONDARY_BUTTON_CLASS))}${attr("aria-expanded", false)}${attr("aria-controls", PANEL_ID)}>Share</button></div> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div>`);
	});
}
//#endregion
//#region src/routes/athletes/[athleteId]/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const title = derived(() => `${data.displayName} on Hyrox Sponsor`);
		const text = derived(() => profileShareText(data.displayName));
		const url = derived(() => profileShareUrl(page.url.origin, page.params.athleteId ?? ""));
		function nearestUpcoming(entries) {
			const nowMs = Date.now();
			let nearest = null;
			for (const entry of entries) {
				const entryMs = new Date(entry.date).getTime();
				if (entryMs > nowMs && (nearest == null || entryMs < new Date(nearest.date).getTime())) nearest = entry;
			}
			return nearest;
		}
		const nextRace = derived(() => nearestUpcoming(data.entries));
		head("r1fqug", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>${escape_html(title())}</title>`);
			});
			$$renderer.push(`<meta name="robots" content="noindex"/> <meta property="og:title"${attr("content", title())}/> <meta property="og:description"${attr("content", text())}/> <meta property="og:url"${attr("content", url())}/> <meta property="og:type" content="website"/>`);
		});
		$$renderer.push(`<main class="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-6 text-ink sm:px-6"><div class="flex flex-wrap items-center justify-between gap-3"><p class="text-sm"><a${attr_class(clsx(LINK_CLASS))} href="/results">All races</a></p> `);
		ShareButton($$renderer, {
			url: url(),
			title: title(),
			text: text()
		});
		$$renderer.push(`<!----></div> <div class="flex flex-col">`);
		ProfileHeader($$renderer, { displayName: data.displayName });
		$$renderer.push(`<!----> `);
		ProfileStats($$renderer, {
			cents: data.lifetimeSponsorshipCents,
			racesListed: data.entries.length,
			racesTruncated: data.entriesTruncated,
			score: data.trust.score,
			band: data.trust.band
		});
		$$renderer.push(`<!----></div> `);
		SponsorCta($$renderer, {
			displayName: data.displayName,
			nextRace: nextRace()
		});
		$$renderer.push(`<!----> <section class="flex flex-col gap-3" aria-labelledby="history-heading"><h2 id="history-heading" class="text-2xl font-black tracking-tight uppercase">Race history</h2> `);
		RaceHistoryList($$renderer, {
			entries: data.entries,
			truncated: data.entriesTruncated
		});
		$$renderer.push(`<!----></section> <p class="text-xs text-ink-soft">Hyrox Sponsor is an independent marketplace and is not affiliated with, endorsed or sponsored by HYROX or its
    organisers.</p></main>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map