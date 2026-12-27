import { a as ensure_array_like, c as stringify, d as attr, f as clsx, h as escape_html, i as derived, o as head, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { _ as HINT_CLASS, a as BADGE_WARN_CLASS, b as LINK_CLASS, c as BANNER_WARN_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS, i as BADGE_SUCCESS_CLASS, r as BADGE_NEUTRAL_CLASS, s as BANNER_SUCCESS_CLASS, t as BADGE_BASE_CLASS, u as CARD_CLASS } from "../../../../chunks/ui-classes.js";
import "../../../../chunks/api-result.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as divisionLabel } from "../../../../chunks/division-label.js";
import { t as BODY_ZONE_LABELS } from "../../../../chunks/body-zone-labels.js";
import { t as Breadcrumbs } from "../../../../chunks/Breadcrumbs.js";
import { a as formatAuctionTime, i as auctionStatusLabel, r as auctionStatusBadgeClass, t as formatCents } from "../../../../chunks/format-cents.js";
import { n as createBrowserBidderSession } from "../../../../chunks/GuestCardCapture.js";
//#region src/lib/auctions/auction-clock.ts
var SECOND_MS = 1e3;
var MINUTE_S = 60;
var HOUR_S = 3600;
var DAY_S = 86400;
function clockOffsetMs(serverNowIso, receivedAtMs, roundTripMs) {
	return Date.parse(serverNowIso) - (receivedAtMs - roundTripMs / 2);
}
function remainingMs(targetIso, nowMs, offsetMs) {
	return Date.parse(targetIso) - (nowMs + offsetMs);
}
function pad(value) {
	return String(value).padStart(2, "0");
}
function countdownText(ms) {
	if (ms <= 0) return "Closing";
	const totalSeconds = Math.ceil(ms / SECOND_MS);
	const days = Math.floor(totalSeconds / DAY_S);
	const hours = Math.floor(totalSeconds % DAY_S / HOUR_S);
	const minutes = Math.floor(totalSeconds % HOUR_S / MINUTE_S);
	const seconds = totalSeconds % MINUTE_S;
	if (days > 0) return `${days}d ${pad(hours)}h`;
	if (hours > 0) return `${pad(hours)}h ${pad(minutes)}m`;
	if (minutes > 0) return `${pad(minutes)}m ${pad(seconds)}s`;
	return `00:${pad(seconds)}`;
}
//#endregion
//#region src/lib/auctions/auction-phase.ts
function derivePhase(status, remainingToCloseMs) {
	if (status === "CLOSED") return "closed";
	if (status === "SCHEDULED") return "scheduled";
	return remainingToCloseMs <= 0 ? "closing" : "open";
}
function outbidNotice(ownAmountCents) {
	return `You were outbid. Your hold of ${formatCents(ownAmountCents)} is being released.`;
}
function leadingNotice(amountCents) {
	return `You are the high bidder at ${formatCents(amountCents)}. Your card has a hold, not a charge.`;
}
//#endregion
//#region src/lib/auctions/AuctionStatusBanner.svelte
function AuctionStatusBanner($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { phase, auction, standing = "none", ownAmountCents = null, reconnecting = false } = $$props;
		const message = derived(() => {
			if (phase === "scheduled") return `Bidding opens ${formatAuctionTime(auction.openAt, auction.race.timezone)}.`;
			if (phase === "closing") return "Closing. Waiting for the final result.";
			if (phase === "closed") return auction.currentBidCents == null ? "This auction ended with no bids." : `Auction closed. Final price ${formatCents(auction.currentBidCents)}.`;
			if (standing === "leading" && (ownAmountCents ?? auction.currentBidCents) != null) return leadingNotice(Math.max(ownAmountCents ?? 0, auction.currentBidCents ?? 0));
			if (standing === "outbid" && ownAmountCents != null) return outbidNotice(ownAmountCents);
			return "Bidding is open.";
		});
		const bannerClass = derived(() => standing === "leading" ? BANNER_SUCCESS_CLASS : standing === "outbid" ? BANNER_WARN_CLASS : CARD_CLASS);
		$$renderer.push(`<div role="status" class="flex flex-col gap-2"><p${attr_class(`${stringify(bannerClass())} font-medium`)}>${escape_html(message())}</p> `);
		if (reconnecting) $$renderer.push(`<!--[0--><p${attr_class(clsx(BANNER_WARN_CLASS))}>Reconnecting. Showing the last known state.</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div>`);
	});
}
//#endregion
//#region src/lib/auctions/AuctionSummary.svelte
function AuctionSummary($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { auction, phase } = $$props;
		const zoneLabel = derived(() => BODY_ZONE_LABELS[auction.zone] ?? auction.zone);
		const closing = derived(() => phase === "closing");
		$$renderer.push(`<section aria-labelledby="summary-heading"${attr_class(`${stringify(CARD_CLASS)} flex flex-col gap-3`)}><div class="flex items-start justify-between gap-3"><h2 id="summary-heading" class="text-lg font-black tracking-tight uppercase">${escape_html(zoneLabel())}</h2> <span${attr_class(clsx(closing() ? `${BADGE_BASE_CLASS} ${BADGE_WARN_CLASS}` : auctionStatusBadgeClass(auction.status)))}>${escape_html(closing() ? "Closing" : auctionStatusLabel(auction.status))}</span></div> <dl class="grid grid-cols-2 gap-x-4 gap-y-3 text-sm"><div class="col-span-2 flex flex-col"><dt class="text-ink-soft">Athlete</dt> <dd class="font-bold"><a${attr_class(`inline-flex min-h-11 items-center ${stringify(LINK_CLASS)}`)}${attr("href", `/athletes/${encodeURIComponent(auction.athlete.id)}`)}>${escape_html(auction.athlete.displayName)}</a></dd></div> <div class="col-span-2 flex flex-col"><dt class="text-ink-soft">Race</dt> <dd class="font-medium">${escape_html(auction.race.name)}, ${escape_html(auction.race.location)} · ${escape_html(divisionLabel(auction.race.division))} ·
        ${escape_html(formatRaceDate(auction.race.date, auction.race.timezone))}</dd></div> <div class="flex flex-col"><dt class="text-ink-soft">${escape_html(auction.currentBidCents == null ? "Bids" : "High bid")}</dt> <dd class="text-lg font-black">`);
		if (auction.currentBidCents != null) $$renderer.push(`<!--[0-->${escape_html(formatCents(auction.currentBidCents))}`);
		else $$renderer.push(`<!--[-1-->No bids yet, floor ${escape_html(formatCents(auction.floorPriceCents))}`);
		$$renderer.push(`<!--]--></dd></div> <div class="flex flex-col"><dt class="text-ink-soft">Bid count</dt> <dd class="text-lg font-black">${escape_html(auction.bidCount)}</dd></div> `);
		if (auction.minNextBidCents != null) $$renderer.push(`<!--[0--><div class="col-span-2 flex flex-col"><dt class="text-ink-soft">Minimum next bid</dt> <dd class="font-bold">${escape_html(formatCents(auction.minNextBidCents))}</dd></div>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></dl></section>`);
	});
}
//#endregion
//#region src/lib/auctions/BidHistory.svelte
function BidHistory($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { bids, truncated, ownMatch = () => false } = $$props;
		function placedTime(iso) {
			return new Intl.DateTimeFormat("en-GB", {
				day: "numeric",
				month: "short",
				hour: "2-digit",
				minute: "2-digit",
				hour12: false,
				timeZone: "UTC"
			}).format(new Date(iso));
		}
		$$renderer.push(`<section aria-labelledby="history-heading"${attr_class(`${stringify(CARD_CLASS)} flex flex-col gap-3`)}><h2 id="history-heading" class="text-lg font-black tracking-tight uppercase">Bid history</h2> `);
		if (bids.length === 0) $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">No bids yet</p>`);
		else {
			$$renderer.push(`<!--[-1--><ol class="flex flex-col divide-y divide-line"><!--[-->`);
			const each_array = ensure_array_like(bids);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let bid = each_array[$$index];
				$$renderer.push(`<li class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2"><span class="flex flex-wrap items-center gap-2"><span class="text-lg font-black">${escape_html(formatCents(bid.amountCents))}</span> <span class="text-sm">${escape_html(bid.bidderLabel)}</span> `);
				if (bid.leading) $$renderer.push(`<!--[0--><span${attr_class(`${stringify(BADGE_BASE_CLASS)} ${stringify(BADGE_SUCCESS_CLASS)}`)}>Leading</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> `);
				if (ownMatch(bid)) $$renderer.push(`<!--[0--><span${attr_class(`${stringify(BADGE_BASE_CLASS)} ${stringify(BADGE_NEUTRAL_CLASS)}`)}>You</span>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></span> <span${attr_class(clsx(HINT_CLASS))}>${escape_html(placedTime(bid.placedAt))} UTC</span></li>`);
			}
			$$renderer.push(`<!--]--></ol>`);
		}
		$$renderer.push(`<!--]--> `);
		if (truncated) $$renderer.push(`<!--[0--><p${attr_class(clsx(HINT_CLASS))}>Showing the ${escape_html(bids.length)} most recent bids.</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/lib/auctions/Countdown.svelte
function Countdown($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { targetIso, offsetMs, label, now = Date.now } = $$props;
		let announcement = "";
		const remaining = derived(() => {
			return remainingMs(targetIso, now(), offsetMs);
		});
		$$renderer.push(`<div class="flex flex-col gap-1"><span class="text-xs font-bold tracking-wide uppercase">${escape_html(label)}</span> <span aria-hidden="true" class="text-4xl leading-none font-black tabular-nums sm:text-5xl">${escape_html(countdownText(remaining()))}</span> <span role="timer" aria-live="polite" class="sr-only">${escape_html(label)}: ${escape_html(announcement)}</span></div>`);
	});
}
function deriveBidStanding(detail, own) {
	if (own == null || detail.currentBidCents == null) return "none";
	return detail.currentBidCents > own.amountCents ? "outbid" : "leading";
}
function isOwnHistoryBid(bid, own) {
	return own != null && bid.amountCents === own.amountCents && bid.placedAt === own.placedAt;
}
//#endregion
//#region src/routes/auctions/[auctionId]/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const initialReceivedAtMs = Date.now();
		const session = createBrowserBidderSession();
		session.storage;
		session.baseUrl;
		let reconnecting = false;
		let nowMs = Date.now();
		let closeNotice = "";
		let ownBid = null;
		const detail = derived(() => data);
		const offsetMs = derived(() => clockOffsetMs(data.serverNow, initialReceivedAtMs, 0));
		const phase = derived(() => derivePhase(detail().status, remainingMs(detail().closeAt, nowMs, offsetMs())));
		const zoneLabel = derived(() => BODY_ZONE_LABELS[detail().zone] ?? detail().zone);
		const title = derived(() => `${zoneLabel()} - ${detail().athlete.displayName}`);
		const countdownTarget = derived(() => phase() === "scheduled" ? detail().openAt : detail().closeAt);
		const countdownLabel = derived(() => phase() === "scheduled" ? "Opens in" : "Closes in");
		const standing = derived(() => deriveBidStanding(detail(), ownBid));
		head("efevsw", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>${escape_html(title())} | Auction</title>`);
			});
			$$renderer.push(`<meta name="robots" content="noindex"/>`);
		});
		$$renderer.push(`<div class="mx-auto flex max-w-4xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">`);
		Breadcrumbs($$renderer, { items: [{
			label: "Auctions",
			href: "/auctions"
		}, { label: detail().athlete.displayName }] });
		$$renderer.push(`<!----> <header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-4`)}><div class="flex flex-col gap-1"><p${attr_class(clsx(EYEBROW_CLASS))}>${escape_html(detail().race.name)}</p> <h1 class="text-2xl font-black tracking-tight uppercase">${escape_html(title())}</h1></div> <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">`);
		if (phase() !== "closed") {
			$$renderer.push("<!--[0-->");
			Countdown($$renderer, {
				targetIso: countdownTarget(),
				offsetMs: offsetMs(),
				label: countdownLabel()
			});
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <div class="flex flex-col gap-1"><span class="text-xs font-bold tracking-wide uppercase">${escape_html(phase() === "closed" ? "Final price" : "High bid")}</span> <span class="text-4xl leading-none font-black tabular-nums sm:text-5xl">${escape_html(formatCents(detail().currentBidCents ?? detail().floorPriceCents))}</span> `);
		if (detail().currentBidCents == null) $$renderer.push(`<!--[0--><span class="text-sm text-white/80">Floor price, no bids yet</span>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div></div></header> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		AuctionStatusBanner($$renderer, {
			phase: phase(),
			auction: detail(),
			standing: standing(),
			ownAmountCents: null,
			reconnecting
		});
		$$renderer.push(`<!----> <p role="status" class="sr-only">${escape_html(closeNotice)}</p> <div class="grid gap-4 md:grid-cols-[2fr_1fr] md:grid-rows-[auto_1fr]"><div class="md:col-start-1">`);
		AuctionSummary($$renderer, {
			auction: detail(),
			phase: phase()
		});
		$$renderer.push(`<!----></div> <div class="md:sticky md:top-4 md:col-start-2 md:row-span-2 md:row-start-1 md:self-start">`);
		$$renderer.push(`<!--[-1--><section aria-labelledby="bid-heading" class="border-2 border-ink bg-surface p-4 shadow-hard"><h2 id="bid-heading" class="text-lg font-black tracking-tight uppercase">Place a bid</h2> <noscript><p class="text-sm">Bidding needs JavaScript. Enable it to place a bid.</p></noscript> <p class="text-sm text-ink-soft">Loading the bid form…</p></section>`);
		$$renderer.push(`<!--]--></div> <div class="md:col-start-1 md:self-start">`);
		BidHistory($$renderer, {
			bids: detail().bids,
			truncated: detail().bidsTruncated,
			ownMatch: (bid) => isOwnHistoryBid(bid, ownBid)
		});
		$$renderer.push(`<!----></div></div></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map