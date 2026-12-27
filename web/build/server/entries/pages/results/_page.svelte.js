import { a as ensure_array_like, d as attr, h as escape_html, o as head } from "../../../chunks/server2.js";
import { t as formatRaceDate } from "../../../chunks/format-race-date.js";
import { t as PageHeader } from "../../../chunks/PageHeader.js";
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
		$$renderer.push(`<div class="mx-auto flex max-w-3xl flex-col gap-6 p-6 text-ink">`);
		PageHeader($$renderer, {
			variant: "hero",
			eyebrow: "Hyrox Sponsor",
			title: "Race results",
			subtitle: "Finish times are reported by athletes. Only times confirmed by staff are ranked."
		});
		$$renderer.push(`<!----> `);
		RaceList($$renderer, {
			races: data.races,
			nextCursor: data.nextCursor
		});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map