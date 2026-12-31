import { a as ensure_array_like, f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../chunks/server2.js";
import { t as session } from "../../chunks/session.svelte.js";
import { E as PRIMARY_BUTTON_ON_DARK_CLASS, b as LINK_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS, l as CARD_BOLD_CLASS, m as FOCUS_RING_CLASS, p as EYEBROW_DARK_CLASS, u as CARD_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../chunks/ui-classes.js";
import { t as authedConnectApi } from "../../chunks/authed-connect-api.js";
import { t as PayoutGateBanner } from "../../chunks/PayoutGateBanner.js";
import { t as formatRaceDate } from "../../chunks/format-race-date.js";
//#region src/lib/athlete-search/QuickSearch.svelte
function QuickSearch($$renderer, $$props) {
	let { id = "quick-search-q" } = $$props;
	$$renderer.push(`<form action="/athletes" method="GET" role="search" class="flex flex-col gap-1"><label${attr("for", id)}${attr_class(`${stringify(LABEL_CLASS)} text-white!`)}>Find an athlete to sponsor</label> <div class="flex gap-2"><input${attr("id", id)} type="search" name="q"${attr_class(`${stringify(INPUT_CLASS)} min-h-11 min-w-0 flex-1 text-base!`)}${attr("maxlength", 50)} autocomplete="off" placeholder="Search athletes by name"/> <button type="submit"${attr_class(`${stringify(PRIMARY_BUTTON_ON_DARK_CLASS)} min-h-11 px-5`)}>Search</button></div></form>`);
}
//#endregion
//#region src/routes/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const connectApi = authedConnectApi();
		const upcomingRaces = derived(() => data?.upcomingRaces ?? []);
		const STEPS = [
			{
				title: "Race",
				body: "Athletes enter a Hyrox race and open auctions for sponsorship space on their body, one zone at a time."
			},
			{
				title: "Win the auction",
				body: "Sponsors and bidders bid on the zone they want. The winning bid takes that space on race day."
			},
			{
				title: "Prove sponsorship",
				body: "After the race the athlete uploads a photo or video of the sponsor on show. Staff review it before the payout."
			}
		];
		const SHORTCUTS = [
			{
				href: "/athletes",
				label: "Find athletes"
			},
			{
				href: "/results",
				label: "Race results"
			},
			{
				href: "/account/entries",
				label: "My race entries"
			},
			{
				href: "/account/payouts",
				label: "Payouts"
			},
			{
				href: "/account/proofs",
				label: "Sponsorship proof"
			},
			{
				href: "/account/floor-prices",
				label: "Floor prices"
			},
			{
				href: "/account/profile",
				label: "Profile"
			}
		];
		head("1uha8ag", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Hyrox Sponsor</title>`);
			});
		});
		$$renderer.push(`<div class="mx-auto flex max-w-3xl flex-col gap-8 p-6 text-ink">`);
		if (session.status === "authenticated") {
			$$renderer.push(`<!--[0--><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-4`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Your dashboard</p> <h1 class="text-2xl font-black tracking-tight uppercase">${escape_html(session.athlete == null ? "Welcome" : `Welcome, ${session.athlete.name}`)}</h1> `);
			QuickSearch($$renderer, {});
			$$renderer.push(`<!----></header> `);
			PayoutGateBanner($$renderer, {
				api: connectApi,
				context: "home"
			});
			$$renderer.push(`<!----> <nav aria-label="Shortcuts"><ul class="grid gap-2 sm:grid-cols-2"><!--[-->`);
			const each_array = ensure_array_like(SHORTCUTS);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let shortcut = each_array[$$index];
				$$renderer.push(`<li><a${attr_class(`${stringify(CARD_CLASS)} block min-h-11 font-medium ${stringify(FOCUS_RING_CLASS)}`)}${attr("href", shortcut.href)}>${escape_html(shortcut.label)}</a></li>`);
			}
			$$renderer.push(`<!--]--></ul></nav>`);
		} else if (session.status === "anonymous") {
			$$renderer.push(`<!--[1--><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-5`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Hyrox Sponsor</p> <h1 class="text-3xl font-black tracking-tight uppercase">Back an athlete. Own a body zone.</h1> <p class="max-w-xl text-base text-white/85">Hyrox athletes auction sponsorship space on their body for race day. Sponsors and bidders win the zones they
        want, and athletes prove the sponsorship happened.</p> <p class="flex flex-wrap items-center gap-x-6 gap-y-3"><a${attr_class(`${stringify(PRIMARY_BUTTON_ON_DARK_CLASS)} inline-flex min-h-11 items-center`)} href="/signup">Sign up as an athlete</a> <a${attr_class(`text-sm font-bold text-volt ${stringify(LINK_CLASS)}`)} href="/athletes">Browse athletes to sponsor</a></p> `);
			QuickSearch($$renderer, {});
			$$renderer.push(`<!----></header> <section class="flex flex-col gap-3" aria-labelledby="how-heading"><h2 id="how-heading" class="text-xl font-black tracking-tight uppercase">How it works</h2> <ol class="grid gap-3 sm:grid-cols-3"><!--[-->`);
			const each_array_1 = ensure_array_like(STEPS);
			for (let index = 0, $$length = each_array_1.length; index < $$length; index++) {
				let step = each_array_1[index];
				$$renderer.push(`<li${attr_class(`${stringify(CARD_BOLD_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Step ${escape_html(index + 1)}</p> <h3 class="text-base font-bold">${escape_html(step.title)}</h3> <p class="text-sm text-ink-soft">${escape_html(step.body)}</p></li>`);
			}
			$$renderer.push(`<!--]--></ol></section> <section class="flex flex-col gap-3" aria-labelledby="races-heading"><h2 id="races-heading" class="text-xl font-black tracking-tight uppercase">Upcoming races</h2> `);
			if (upcomingRaces().length === 0) $$renderer.push(`<!--[0--><div${attr_class(`${stringify(CARD_CLASS)} flex flex-col gap-2`)}><p class="text-sm text-ink-soft">No upcoming races are listed yet. Check back soon.</p> <p class="text-sm"><a${attr_class(clsx(LINK_CLASS))} href="/results">Browse race results</a></p></div>`);
			else {
				$$renderer.push(`<!--[-1--><ul class="flex flex-col gap-2"><!--[-->`);
				const each_array_2 = ensure_array_like(upcomingRaces());
				for (let $$index_2 = 0, $$length = each_array_2.length; $$index_2 < $$length; $$index_2++) {
					let race = each_array_2[$$index_2];
					$$renderer.push(`<li><a${attr_class(`${stringify(CARD_CLASS)} flex min-h-11 flex-col gap-0.5 hover:bg-surface-muted ${stringify(FOCUS_RING_CLASS)}`)}${attr("href", `/results/${encodeURIComponent(race.id)}`)}><span class="font-semibold underline">${escape_html(race.name)}</span> <span class="text-sm text-ink-soft">${escape_html(race.location)} · ${escape_html(formatRaceDate(race.date, race.timezone))}</span></a></li>`);
				}
				$$renderer.push(`<!--]--></ul> <p class="text-sm"><a${attr_class(clsx(LINK_CLASS))} href="/results">All races</a></p>`);
			}
			$$renderer.push(`<!--]--></section>`);
		} else $$renderer.push(`<!--[-1--><p role="status" class="text-sm text-ink-soft">Checking session...</p>`);
		$$renderer.push(`<!--]--></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map