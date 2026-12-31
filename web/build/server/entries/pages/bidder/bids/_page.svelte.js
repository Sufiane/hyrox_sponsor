import { a as ensure_array_like, f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { D as SECONDARY_BUTTON_CLASS, b as LINK_CLASS, c as BANNER_WARN_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS, l as CARD_BOLD_CLASS, m as FOCUS_RING_CLASS } from "../../../../chunks/ui-classes.js";
import { t as BODY_ZONE_LABELS } from "../../../../chunks/body-zone-labels.js";
import { t as formatCents } from "../../../../chunks/format-cents.js";
import { t as createBrowserBidderSession } from "../../../../chunks/bidder-session.js";
import { c as createBidderPortalApi, i as formatPortalDate, l as BidderGate, n as proofCopy, o as loadPortalState, r as standingCopy, t as disputeCopy } from "../../../../chunks/standing-copy.js";
//#region src/lib/bidder-portal/BidRow.svelte
function BidRow($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { item } = $$props;
		const zoneLabel = derived(() => BODY_ZONE_LABELS[item.zone] ?? item.zone);
		const standing = derived(() => standingCopy(item.standing));
		const proof = derived(() => item.proofState == null || item.proofState === "none" && item.standing === "refunded" ? null : proofCopy(item.proofState));
		const dispute = derived(() => item.disputeState == null ? null : disputeCopy(item.disputeState));
		$$renderer.push(`<a${attr_class(`${stringify(CARD_BOLD_CLASS)} flex min-h-11 flex-col gap-3 hover:bg-surface-muted ${stringify(FOCUS_RING_CLASS)}`)}${attr("href", `/bidder/bids/${encodeURIComponent(item.auctionId)}`)}><span class="flex items-start justify-between gap-3"><span class="text-lg font-black tracking-tight uppercase">${escape_html(zoneLabel())}</span> <span${attr_class(clsx(standing().badgeClass))}>${escape_html(standing().label)}</span></span> <span class="flex flex-col text-sm"><span class="font-bold">${escape_html(item.athlete.displayName)}</span> <span class="text-ink-soft">${escape_html(item.race.name)} · ${escape_html(formatPortalDate(item.race.date))}</span></span> <span class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span class="text-xl font-black tabular-nums">${escape_html(formatCents(item.myBidCents))}</span> <span class="text-sm text-ink-soft">Your bid`);
		if (item.currentBidCents != null) $$renderer.push(`<!--[0-->, current ${escape_html(formatCents(item.currentBidCents))}`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></span></span> `);
		if (proof() != null || dispute() != null) {
			$$renderer.push(`<!--[0--><span class="flex flex-wrap gap-2">`);
			if (proof() != null) $$renderer.push(`<!--[0--><span${attr_class(clsx(proof().badgeClass))}>${escape_html(proof().label)}</span>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--> `);
			if (dispute() != null) $$renderer.push(`<!--[0--><span${attr_class(clsx(dispute().badgeClass))}>${escape_html(dispute().label)}</span>`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]--></span>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></a>`);
	});
}
//#endregion
//#region src/routes/bidder/bids/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const session = createBrowserBidderSession();
		const portal = createBidderPortalApi(session.baseUrl, fetch);
		let state = { kind: "loading" };
		let requestId = 0;
		async function load() {
			requestId += 1;
			const current = requestId;
			state = { kind: "loading" };
			const next = await loadPortalState(session.tokenStore, (token) => portal.listBids(token));
			if (current === requestId) state = next;
		}
		head("1vay4o8", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>My bids</title>`);
			});
			$$renderer.push(`<meta name="robots" content="noindex"/> <meta name="referrer" content="no-referrer"/>`);
		});
		$$renderer.push(`<div class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 text-ink sm:px-6"><header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>Guest bidder</p> <h1 class="text-2xl font-black tracking-tight uppercase">My bids</h1></header> `);
		BidderGate($$renderer, {
			state,
			recoveryApi: session.api,
			onretry: () => void load(),
			children: ($$renderer) => {
				if (state.kind === "ready") {
					$$renderer.push("<!--[0-->");
					if (state.value.items.length === 0) $$renderer.push(`<!--[0--><section class="flex flex-col items-start gap-3" aria-labelledby="empty-heading"><h2 id="empty-heading" class="text-lg font-black tracking-tight uppercase">No bids yet</h2> <p class="text-sm text-ink-soft">Bids you place on this device or after signing in show up here.</p> <a${attr_class(`inline-flex min-h-11 items-center font-medium ${stringify(LINK_CLASS)}`)} href="/auctions">Browse auctions</a></section>`);
					else {
						$$renderer.push(`<!--[-1--><div class="flex justify-end"><button${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11`)} type="button">Refresh</button></div> <ul class="flex flex-col gap-3"><!--[-->`);
						const each_array = ensure_array_like(state.value.items);
						for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
							let item = each_array[$$index];
							$$renderer.push(`<li>`);
							BidRow($$renderer, { item });
							$$renderer.push(`<!----></li>`);
						}
						$$renderer.push(`<!--]--></ul> `);
						if (state.value.truncated) $$renderer.push(`<!--[0--><p${attr_class(clsx(BANNER_WARN_CLASS))}>Showing your 100 most recent auctions.</p>`);
						else $$renderer.push("<!--[-1-->");
						$$renderer.push(`<!--]-->`);
					}
					$$renderer.push(`<!--]-->`);
				} else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]-->`);
			},
			$$slots: { default: true }
		});
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map