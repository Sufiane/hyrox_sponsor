import { a as ensure_array_like, f as attr, g as escape_html, l as stringify, p as clsx, t as attr_class } from "./server2.js";
import { C as PAGE_SUB_CLASS, D as SECONDARY_BUTTON_CLASS, T as PRIMARY_BUTTON_CLASS, _ as HINT_CLASS, a as BADGE_WARN_CLASS, b as LINK_CLASS, i as BADGE_SUCCESS_CLASS, n as BADGE_DANGER_CLASS, o as BANNER_DANGER_CLASS, r as BADGE_NEUTRAL_CLASS, t as BADGE_BASE_CLASS, u as CARD_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "./ui-classes.js";
import { n as sendJson } from "./api-result.js";
//#region src/lib/bidder-portal/RecoveryRequestForm.svelte
function RecoveryRequestForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api } = $$props;
		let email = "";
		let busy = false;
		$$renderer.push(`<form class="flex flex-col gap-3" novalidate=""><div class="flex flex-col gap-1"><label${attr_class(clsx(LABEL_CLASS))} for="recovery-email">Email you bid with</label> <input id="recovery-email"${attr_class(`${stringify(INPUT_CLASS)} min-h-11 text-base`)} type="email" autocomplete="email" inputmode="email"${attr("value", email)}${attr("aria-invalid", false)}${attr("aria-describedby", "recovery-email-hint")}/> <p id="recovery-email-hint"${attr_class(clsx(HINT_CLASS))}>We email a sign-in link to this address.</p></div> <div aria-live="polite">`);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <button${attr_class(`${stringify(PRIMARY_BUTTON_CLASS)} min-h-11 self-start`)} type="submit"${attr("disabled", busy, true)}>${escape_html("Email me a sign-in link")}</button></form>`);
	});
}
//#endregion
//#region src/lib/bidder-portal/BidderGate.svelte
function BidderGate($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { state, recoveryApi, onretry, children, notFound } = $$props;
		if (state.kind === "loading") {
			$$renderer.push(`<!--[0--><div aria-busy="true" class="flex flex-col gap-3"><span class="sr-only" role="status">Loading</span> <!--[-->`);
			const each_array = ensure_array_like([
				0,
				1,
				2
			]);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				each_array[$$index];
				$$renderer.push(`<div${attr_class(`${stringify(CARD_CLASS)} h-24 animate-pulse bg-surface-muted motion-reduce:animate-none`)}></div>`);
			}
			$$renderer.push(`<!--]--></div>`);
		} else if (state.kind === "signed_out") {
			$$renderer.push(`<!--[1--><section${attr_class(`${stringify(CARD_CLASS)} flex flex-col gap-4`)} aria-labelledby="signed-out-heading"><div class="flex flex-col gap-1"><h2 id="signed-out-heading" class="text-lg font-black tracking-tight uppercase">${escape_html(state.expired ? "Your session expired" : "Sign in to see your bids")}</h2> <p${attr_class(clsx(PAGE_SUB_CLASS))}>Bidding does not need an account. Get a sign-in link by email to see your bids on this device.</p></div> `);
			RecoveryRequestForm($$renderer, { api: recoveryApi });
			$$renderer.push(`<!----> <p class="text-sm">Have not bid yet? <a${attr_class(clsx(LINK_CLASS))} href="/auctions">Browse auctions</a></p></section>`);
		} else if (state.kind === "error") $$renderer.push(`<!--[2--><div class="flex flex-col items-start gap-3"><p role="alert"${attr_class(clsx(BANNER_DANGER_CLASS))}>${escape_html(state.message)}</p> <button${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11`)} type="button">Try again</button></div>`);
		else if (state.kind === "not_found") {
			$$renderer.push("<!--[3-->");
			if (notFound != null) {
				$$renderer.push("<!--[0-->");
				notFound($$renderer);
				$$renderer.push(`<!---->`);
			} else $$renderer.push(`<!--[-1--><p role="alert"${attr_class(clsx(BANNER_DANGER_CLASS))}>We could not find that page.</p>`);
			$$renderer.push(`<!--]-->`);
		} else {
			$$renderer.push("<!--[-1-->");
			children($$renderer);
			$$renderer.push(`<!---->`);
		}
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/lib/bidder-portal/bidder-portal-api.ts
var TOKEN_REQUIRED = {
	ok: false,
	status: 401,
	code: "bidder_token_required"
};
function createBidderPortalApi(baseUrl, fetchImpl) {
	return {
		async listBids(token) {
			if (token == null) return TOKEN_REQUIRED;
			return sendJson(fetchImpl, `${baseUrl}/bidders/me/bids`, { headers: { "x-bidder-token": token } });
		},
		async getAuction(auctionId, token) {
			if (token == null) return TOKEN_REQUIRED;
			return sendJson(fetchImpl, `${baseUrl}/bidders/me/auctions/${encodeURIComponent(auctionId)}`, { headers: { "x-bidder-token": token } });
		}
	};
}
//#endregion
//#region src/lib/bidder-portal/portal-errors.ts
var MESSAGES = {
	bidder_token_required: "Your session expired. Request a new sign-in link.",
	auction_not_found: "We could not find that auction among your bids.",
	request_failed: "We could not reach the server. Check your connection and try again."
};
function portalErrorMessage(code, status) {
	if (status === 429) return "Too many requests. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/bidder-portal/bidder-portal-state.ts
async function loadPortalState(tokenStore, fetcher) {
	const token = tokenStore.get();
	if (token == null) return {
		kind: "signed_out",
		expired: false
	};
	const result = await fetcher(token);
	if (result.ok) return {
		kind: "ready",
		value: result.value
	};
	if (result.status === 401) {
		tokenStore.clear();
		return {
			kind: "signed_out",
			expired: true
		};
	}
	if (result.status === 404) return { kind: "not_found" };
	return {
		kind: "error",
		message: portalErrorMessage(result.code, result.status)
	};
}
//#endregion
//#region src/lib/bidder-portal/format-portal-date.ts
function format(iso, options) {
	return new Intl.DateTimeFormat("en-GB", {
		...options,
		timeZone: "UTC"
	}).format(new Date(iso));
}
function formatPortalDate(iso) {
	return format(iso, {
		day: "numeric",
		month: "short",
		year: "numeric"
	});
}
function formatPortalDateTime(iso) {
	return `${format(iso, {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false
	})} UTC`;
}
//#endregion
//#region src/lib/bidder-portal/standing-copy.ts
var SUCCESS = `${BADGE_BASE_CLASS} ${BADGE_SUCCESS_CLASS}`;
var WARN = `${BADGE_BASE_CLASS} ${BADGE_WARN_CLASS}`;
var DANGER = `${BADGE_BASE_CLASS} ${BADGE_DANGER_CLASS}`;
var NEUTRAL = `${BADGE_BASE_CLASS} ${BADGE_NEUTRAL_CLASS}`;
var STANDINGS = {
	leading: {
		label: "Leading",
		badgeClass: SUCCESS,
		hint: "You hold the highest bid while the auction runs."
	},
	pending_result: {
		label: "Confirming result",
		badgeClass: WARN,
		hint: "Bidding has closed. We are confirming the winner and payment."
	},
	outbid: {
		label: "Outbid",
		badgeClass: WARN,
		hint: "Another bidder is ahead of you."
	},
	won: {
		label: "Won",
		badgeClass: SUCCESS,
		hint: "You won this zone. The athlete now submits proof."
	},
	lost: {
		label: "Lost",
		badgeClass: NEUTRAL,
		hint: "The auction closed and another bidder won."
	},
	refunded: {
		label: "Refunded",
		badgeClass: NEUTRAL,
		hint: "Your payment for this zone was refunded."
	},
	payment_failed: {
		label: "Payment failed",
		badgeClass: DANGER,
		hint: "We could not collect payment for this bid."
	}
};
var PROOFS = {
	none: {
		label: "Waiting for proof",
		badgeClass: NEUTRAL,
		hint: "The athlete has not submitted proof yet."
	},
	pending: {
		label: "Proof under review",
		badgeClass: WARN,
		hint: "Proof received. Our team is reviewing it."
	},
	approved: {
		label: "Proof approved",
		badgeClass: SUCCESS,
		hint: "Our team approved the proof."
	},
	rejected: {
		label: "Proof being redone",
		badgeClass: WARN,
		hint: "The proof was not accepted. The athlete is resubmitting."
	}
};
var DISPUTES = {
	disputed: {
		label: "Disputed",
		badgeClass: WARN,
		hint: "Your dispute is open and payout is paused."
	},
	under_arbitration: {
		label: "Under arbitration",
		badgeClass: WARN,
		hint: "Staff are reviewing both sides of your dispute."
	},
	resolved_refunded: {
		label: "Resolved: refunded",
		badgeClass: SUCCESS,
		hint: "Staff upheld your dispute and refunded you."
	},
	resolved_upheld: {
		label: "Resolved: sale upheld",
		badgeClass: NEUTRAL,
		hint: "Staff reviewed your dispute and kept the sale in place."
	}
};
function standingCopy(standing) {
	return STANDINGS[standing];
}
function proofCopy(state) {
	return PROOFS[state];
}
function disputeCopy(state) {
	return DISPUTES[state];
}
//#endregion
export { formatPortalDateTime as a, createBidderPortalApi as c, formatPortalDate as i, BidderGate as l, proofCopy as n, loadPortalState as o, standingCopy as r, TOKEN_REQUIRED as s, disputeCopy as t };

//# sourceMappingURL=standing-copy.js.map