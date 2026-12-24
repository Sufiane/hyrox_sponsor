import { a as ensure_array_like, c as stringify, d as attr, f as clsx, m as escape_html, o as head, t as attr_class } from "../../../chunks/server2.js";
import { d as HERO_CLASS, l as EYEBROW_CLASS, m as LINK_CLASS } from "../../../chunks/ui-classes.js";
import { t as formatRaceDate } from "../../../chunks/format-race-date.js";
//#region src/lib/results/RaceList.svelte
function RaceList($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { races, nextCursor } = $$props;
		if (races.length === 0) $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">No race results have been published yet.</p>`);
		else {
			$$renderer.push(`<!--[-1--><ul class="flex flex-col divide-y divide-line border-y border-line"><!--[-->`);
			const each_array = ensure_array_like(races);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let race = each_array[$$index];
				$$renderer.push(`<li><a class="flex flex-col gap-1 py-3 hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-volt-dark sm:flex-row sm:items-baseline sm:justify-between"${attr("href", `/results/${encodeURIComponent(race.id)}`)}><span class="flex flex-col"><span class="font-medium text-ink underline">${escape_html(race.name)}</span> <span class="text-sm text-ink-soft">${escape_html(race.location)} · ${escape_html(formatRaceDate(race.date, race.timezone))}</span></span> <span class="text-sm text-ink-soft">${escape_html(race.resultCount)}
            ${escape_html(race.resultCount === 1 ? "result" : "results")}, ${escape_html(race.verifiedCount)} verified</span></a></li>`);
			}
			$$renderer.push(`<!--]--></ul>`);
		}
		$$renderer.push(`<!--]--> `);
		if (nextCursor != null) $$renderer.push(`<!--[0--><p class="mt-4"><a class="text-sm underline"${attr("href", `/results?cursor=${encodeURIComponent(nextCursor)}`)}>Next races</a></p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/results/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		head("bxfdlt", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Race results</title>`);
			});
		});
		$$renderer.push(`<main class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink"><p class="text-sm"><a${attr_class(clsx(LINK_CLASS))} href="/">Home</a></p> <header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Hyrox Sponsor</p> <h1 class="text-2xl font-black tracking-tight uppercase">Race results</h1> <p class="text-sm text-white/80">Finish times are reported by athletes. Only times confirmed by staff are ranked.</p></header> `);
		RaceList($$renderer, {
			races: data.races,
			nextCursor: data.nextCursor
		});
		$$renderer.push(`<!----></main>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map