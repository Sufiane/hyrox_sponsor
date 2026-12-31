import { a as ensure_array_like, f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../chunks/server2.js";
import { D as SECONDARY_BUTTON_CLASS, T as PRIMARY_BUTTON_CLASS, b as LINK_CLASS, c as BANNER_WARN_CLASS, l as CARD_BOLD_CLASS, m as FOCUS_RING_CLASS, o as BANNER_DANGER_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../../chunks/ui-classes.js";
import { t as formatRaceDate } from "../../../chunks/format-race-date.js";
import { t as PageHeader } from "../../../chunks/PageHeader.js";
import { t as divisionLabel } from "../../../chunks/division-label.js";
import { t as BODY_ZONES } from "../../../chunks/body-zone.js";
import { t as BODY_ZONE_LABELS } from "../../../chunks/body-zone-labels.js";
import { n as auctionStatusLabel, r as formatAuctionTime, t as auctionStatusBadgeClass } from "../../../chunks/auction-status.js";
import { t as formatCents } from "../../../chunks/format-cents.js";
import { t as auctionListHref } from "../../../chunks/auction-list-url.js";
//#region src/lib/auctions/AuctionCard.svelte
function AuctionCard($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { auction } = $$props;
		const zoneLabel = derived(() => BODY_ZONE_LABELS[auction.zone] ?? auction.zone);
		const timeText = derived(() => auction.status === "SCHEDULED" ? `Opens ${formatAuctionTime(auction.openAt, auction.race.timezone)}` : `${auction.status === "OPEN" ? "Closes" : "Closed"} ${formatAuctionTime(auction.closeAt, auction.race.timezone)}`);
		$$renderer.push(`<li><a${attr_class(`${stringify(CARD_BOLD_CLASS)} flex min-h-11 flex-col gap-3 hover:bg-surface-muted ${stringify(FOCUS_RING_CLASS)}`)}${attr("href", `/auctions/${encodeURIComponent(auction.id)}`)}><span class="flex items-start justify-between gap-3"><span class="text-lg font-black tracking-tight uppercase">${escape_html(zoneLabel())}</span> <span${attr_class(clsx(auctionStatusBadgeClass(auction.status)))}>${escape_html(auctionStatusLabel(auction.status))}</span></span> <span class="flex flex-col text-sm"><span class="font-bold">${escape_html(auction.athlete.displayName)}</span> <span class="text-ink-soft">${escape_html(auction.race.name)} · ${escape_html(divisionLabel(auction.race.division))} · ${escape_html(formatRaceDate(auction.race.date, auction.race.timezone))}</span></span> <span class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">`);
		if (auction.currentBidCents != null) $$renderer.push(`<!--[0--><span class="text-xl font-black">${escape_html(formatCents(auction.currentBidCents))}</span>`);
		else $$renderer.push(`<!--[-1--><span class="text-sm font-medium">No bids, from ${escape_html(formatCents(auction.floorPriceCents))}</span>`);
		$$renderer.push(`<!--]--> <span class="text-sm text-ink-soft">${escape_html(timeText())}</span></span></a></li>`);
	});
}
//#endregion
//#region src/lib/auctions/AuctionFilters.svelte
function AuctionFilters($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const STATUS_OPTIONS = [
			{
				label: "Open and upcoming",
				status: void 0
			},
			{
				label: "Open",
				status: "open"
			},
			{
				label: "Upcoming",
				status: "scheduled"
			},
			{
				label: "Closed",
				status: "closed"
			}
		];
		const CHIP_CLASS = `inline-flex min-h-11 items-center rounded-full border border-line-strong px-4 text-sm font-medium aria-[current=true]:border-pitch aria-[current=true]:bg-pitch aria-[current=true]:font-bold aria-[current=true]:text-volt ${FOCUS_RING_CLASS}`;
		let { params } = $$props;
		const scoped = derived(() => params.raceId != null || params.athleteId != null);
		$$renderer.push(`<div class="flex flex-col gap-3"><nav aria-label="Auction status" class="flex flex-wrap gap-2"><!--[-->`);
		const each_array = ensure_array_like(STATUS_OPTIONS);
		for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
			let option = each_array[$$index];
			$$renderer.push(`<a${attr_class(clsx(CHIP_CLASS))}${attr("href", auctionListHref({
				...params,
				status: option.status,
				cursor: void 0
			}))}${attr("aria-current", params.status === option.status ? "true" : void 0)}>${escape_html(option.label)}</a>`);
		}
		$$renderer.push(`<!--]--></nav> <form method="get" action="/auctions" class="flex flex-wrap items-end gap-3">`);
		if (params.raceId != null) $$renderer.push(`<!--[0--><input type="hidden" name="raceId"${attr("value", params.raceId)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (params.athleteId != null) $$renderer.push(`<!--[0--><input type="hidden" name="athleteId"${attr("value", params.athleteId)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (params.status != null) $$renderer.push(`<!--[0--><input type="hidden" name="status"${attr("value", params.status)}/>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <label class="flex flex-col gap-1"><span${attr_class(clsx(LABEL_CLASS))}>Body zone</span> `);
		$$renderer.select({
			class: `${stringify(INPUT_CLASS)} min-h-11 text-base`,
			name: "zone",
			value: params.zone ?? ""
		}, ($$renderer) => {
			$$renderer.option({ value: "" }, ($$renderer) => {
				$$renderer.push(`All zones`);
			});
			$$renderer.push(`<!--[-->`);
			const each_array_1 = ensure_array_like(BODY_ZONES);
			for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
				let zone = each_array_1[$$index_1];
				$$renderer.option({
					value: zone,
					selected: params.zone === zone
				}, ($$renderer) => {
					$$renderer.push(`${escape_html(BODY_ZONE_LABELS[zone])}`);
				});
			}
			$$renderer.push(`<!--]-->`);
		});
		$$renderer.push(`</label> <button${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11`)} type="submit">Apply</button> `);
		if (scoped()) $$renderer.push(`<!--[0--><a${attr_class(`${stringify(LINK_CLASS)} inline-flex min-h-11 items-center text-sm`)}${attr("href", auctionListHref({ status: params.status }))}>Clear race and athlete filter</a>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></form></div>`);
	});
}
//#endregion
//#region src/routes/auctions/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const items = derived(() => data.page?.items ?? []);
		const nextCursor = derived(() => data.page?.nextCursor ?? null);
		head("l4eurj", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Auctions | Hyrox Sponsor</title>`);
			});
			$$renderer.push(`<meta name="robots" content="noindex"/>`);
		});
		$$renderer.push(`<div class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">`);
		PageHeader($$renderer, {
			variant: "hero",
			eyebrow: "Hyrox Sponsor",
			title: "Auctions",
			subtitle: "Bid for a sponsor spot on an athlete's body zone. A bid places a hold on your card, not a charge."
		});
		$$renderer.push(`<!----> `);
		AuctionFilters($$renderer, { params: data.params });
		$$renderer.push(`<!----> <section aria-labelledby="auction-results-heading" class="flex flex-col gap-4"><h2 id="auction-results-heading" class="sr-only">Auctions</h2> `);
		if (data.status === "rate_limited") $$renderer.push(`<!--[0--><div role="alert"${attr_class(clsx(BANNER_WARN_CLASS))}>Too many requests. Try again in a minute.</div>`);
		else if (data.status === "invalid") $$renderer.push(`<!--[1--><div role="alert"${attr_class(`${stringify(BANNER_WARN_CLASS)} flex flex-wrap items-center gap-x-3 gap-y-1`)}><span>Those filters could not be understood.</span> <a${attr_class(clsx(LINK_CLASS))} href="/auctions">Reset filters</a></div>`);
		else if (data.status === "unavailable") $$renderer.push(`<!--[2--><div role="alert"${attr_class(`${stringify(BANNER_DANGER_CLASS)} flex flex-wrap items-center gap-x-3 gap-y-1`)}><span>Auctions are unavailable right now.</span> <a${attr_class(clsx(LINK_CLASS))}${attr("href", auctionListHref(data.params))}>Try again</a></div>`);
		else if (items().length === 0) $$renderer.push(`<!--[3--><div role="status" class="flex flex-col gap-2 border-y border-line py-8 text-center"><p class="font-bold text-ink">No auctions match</p> <p class="text-sm text-ink-soft">Try another status or zone.</p> <p><a${attr_class(clsx(LINK_CLASS))} href="/auctions">Clear filters</a></p></div>`);
		else {
			$$renderer.push(`<!--[-1--><ul class="grid gap-3 sm:grid-cols-2"><!--[-->`);
			const each_array = ensure_array_like(items());
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let auction = each_array[$$index];
				AuctionCard($$renderer, { auction });
			}
			$$renderer.push(`<!--]--></ul>`);
		}
		$$renderer.push(`<!--]--> `);
		if (data.status === "ok" && (nextCursor() != null || data.params.cursor != null)) {
			$$renderer.push(`<!--[0--><nav aria-label="Pagination" class="flex flex-wrap items-center gap-3">`);
			if (data.params.cursor != null) $$renderer.push(`<!--[0--><a${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} inline-flex min-h-11 items-center`)}${attr("href", auctionListHref({
				...data.params,
				cursor: void 0
			}))}>Back to first page</a>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> `);
			if (nextCursor() != null) $$renderer.push(`<!--[0--><a${attr_class(`${stringify(PRIMARY_BUTTON_CLASS)} inline-flex min-h-11 items-center`)}${attr("href", auctionListHref({
				...data.params,
				cursor: nextCursor()
			}))}>Load more</a>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></nav>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section> <p class="text-sm"><a${attr_class(clsx(LINK_CLASS))} href="/results">Race results</a></p></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map