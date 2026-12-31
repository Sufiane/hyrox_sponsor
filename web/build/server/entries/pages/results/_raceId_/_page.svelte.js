import { a as ensure_array_like, f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../../chunks/server2.js";
import { b as LINK_CLASS } from "../../../../chunks/ui-classes.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import { t as divisionLabel } from "../../../../chunks/division-label.js";
import { t as Breadcrumbs } from "../../../../chunks/Breadcrumbs.js";
import { t as formatFinishTime } from "../../../../chunks/format-finish-time.js";
//#region src/lib/results/DivisionNav.svelte
function DivisionNav($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { divisions, current, hrefFor } = $$props;
		$$renderer.push(`<nav aria-label="Divisions"><ul class="flex flex-wrap gap-2"><!--[-->`);
		const each_array = ensure_array_like(divisions);
		for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
			let entry = each_array[$$index];
			const active = entry.division === current;
			$$renderer.push(`<li><a${attr_class(`inline-flex items-baseline gap-1.5 rounded border px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark ${active ? "border-pitch bg-pitch font-bold text-volt" : "border-line-strong text-ink hover:bg-surface-muted"}`)}${attr("href", hrefFor(entry.division))}${attr("aria-current", active ? "page" : void 0)}>${escape_html(divisionLabel(entry.division))} <span${attr_class(clsx(active ? "text-volt/80" : "text-ink-soft"))}>${escape_html(entry.resultCount)}</span></a></li>`);
		}
		$$renderer.push(`<!--]--></ul></nav>`);
	});
}
//#endregion
//#region src/lib/results/Leaderboard.svelte
function Leaderboard($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { items, total, page, pageSize, caption, hrefForPage } = $$props;
		const verifiedItems = derived(() => items.filter((item) => item.verified));
		const unverifiedItems = derived(() => items.filter((item) => !item.verified));
		const pageCount = derived(() => Math.max(1, Math.ceil(total / pageSize)));
		const CELL = "px-3 py-2";
		const HEAD = "px-3 py-2 text-left text-sm font-medium text-ink";
		const LINK = "text-sm underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark";
		if (items.length === 0) $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">No results on this page.</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (verifiedItems().length > 0) {
			$$renderer.push(`<!--[0--><div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><caption class="sr-only">${escape_html(caption)}: ranked, verified results</caption><thead class="border-b border-line-strong"><tr><th scope="col"${attr_class(clsx(HEAD))}>Rank</th><th scope="col"${attr_class(clsx(HEAD))}>Athlete</th><th scope="col"${attr_class(`${HEAD} text-right`)}>Time</th><th scope="col"${attr_class(clsx(HEAD))}>Status</th></tr></thead><tbody class="divide-y divide-line"><!--[-->`);
			const each_array = ensure_array_like(verifiedItems());
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let item = each_array[$$index];
				$$renderer.push(`<tr><td${attr_class(`${CELL} tabular-nums`)}>${escape_html(item.rank)}</td><td${attr_class(`${CELL} text-ink`)}>${escape_html(item.displayName)}</td><td${attr_class(`${CELL} text-right tabular-nums text-ink`)}>${escape_html(formatFinishTime(item.finishTimeSeconds))}</td><td${attr_class(clsx(CELL))}><span class="inline-flex items-center gap-1 text-success-ink"><svg aria-hidden="true" viewBox="0 0 16 16" class="size-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5l3.2 3.2L13 4.8"></path></svg> Verified</span></td></tr>`);
			}
			$$renderer.push(`<!--]--></tbody></table></div>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (unverifiedItems().length > 0) {
			$$renderer.push(`<!--[0--><section class="mt-8 flex flex-col gap-2" aria-labelledby="unverified-heading"><h3 id="unverified-heading" class="text-base font-semibold text-ink">Unverified results</h3> <p class="text-sm text-ink-soft">Self-reported times still waiting for staff review. They are not ranked.</p> <div class="overflow-x-auto"><table class="w-full border-collapse text-sm"><caption class="sr-only">${escape_html(caption)}: unverified, unranked results</caption><thead class="border-b border-line-strong"><tr><th scope="col"${attr_class(clsx(HEAD))}>Athlete</th><th scope="col"${attr_class(`${HEAD} text-right`)}>Time</th><th scope="col"${attr_class(clsx(HEAD))}>Status</th></tr></thead><tbody class="divide-y divide-line"><!--[-->`);
			const each_array_1 = ensure_array_like(unverifiedItems());
			for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
				let item = each_array_1[$$index_1];
				$$renderer.push(`<tr><td${attr_class(`${CELL} text-ink`)}>${escape_html(item.displayName)}</td><td${attr_class(`${CELL} text-right tabular-nums text-ink`)}>${escape_html(formatFinishTime(item.finishTimeSeconds))}</td><td${attr_class(`${CELL} text-ink-soft`)}>Unverified</td></tr>`);
			}
			$$renderer.push(`<!--]--></tbody></table></div></section>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (pageCount() > 1) {
			$$renderer.push(`<!--[0--><nav class="mt-6 flex items-center gap-4" aria-label="Pagination">`);
			if (page > 1) $$renderer.push(`<!--[0--><a${attr_class(clsx(LINK))}${attr("href", hrefForPage(page - 1))} rel="prev">Previous page</a>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> <span class="text-sm text-ink-soft">Page ${escape_html(page)} of ${escape_html(pageCount())}</span> `);
			if (page < pageCount()) $$renderer.push(`<!--[0--><a${attr_class(clsx(LINK))}${attr("href", hrefForPage(page + 1))} rel="next">Next page</a>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></nav>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/results/[raceId]/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const heading = derived(() => data.division == null ? "" : divisionLabel(data.division));
		function divisionHref(division) {
			return `?division=${encodeURIComponent(division)}`;
		}
		function pageHref(division, page) {
			return `?division=${encodeURIComponent(division)}&page=${page}`;
		}
		head("12lfgqc", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>${escape_html(data.race.name)} results</title>`);
			});
		});
		$$renderer.push(`<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">`);
		Breadcrumbs($$renderer, { items: [{
			label: "Races",
			href: "/results"
		}, { label: data.race.name }] });
		$$renderer.push(`<!----> `);
		PageHeader($$renderer, {
			variant: "hero",
			eyebrow: "Race results",
			title: data.race.name,
			subtitle: `${stringify(data.race.location)} · ${stringify(formatRaceDate(data.race.date, data.race.timezone))}`
		});
		$$renderer.push(`<!----> <p class="text-sm"><a${attr_class(`inline-flex min-h-11 items-center ${stringify(LINK_CLASS)}`)}${attr("href", `/auctions?raceId=${stringify(encodeURIComponent(data.race.id))}`)}>Sponsor zones in this race</a></p> `);
		if (data.results != null && data.division != null) {
			$$renderer.push("<!--[0-->");
			const division = data.division;
			DivisionNav($$renderer, {
				divisions: data.race.divisions,
				current: data.division,
				hrefFor: divisionHref
			});
			$$renderer.push(`<!----> <section class="flex flex-col gap-3" aria-labelledby="division-heading"><h2 id="division-heading" class="text-base font-semibold">${escape_html(heading())}</h2> <p class="text-sm text-ink-soft">${escape_html(data.results.verifiedTotal)} verified of ${escape_html(data.results.total)}
        ${escape_html(data.results.total === 1 ? "result" : "results")}</p> `);
			Leaderboard($$renderer, {
				items: data.results.items,
				total: data.results.total,
				page: data.page,
				pageSize: 50,
				caption: heading(),
				hrefForPage: (page) => pageHref(division, page)
			});
			$$renderer.push(`<!----></section>`);
		} else $$renderer.push(`<!--[-1--><p class="text-sm text-ink-soft">No results have been published for this race.</p>`);
		$$renderer.push(`<!--]--></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map