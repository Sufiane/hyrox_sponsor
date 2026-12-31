import { g as escape_html, l as stringify, t as attr_class } from "./server2.js";
import { T as PRIMARY_BUTTON_CLASS } from "./ui-classes.js";
//#region src/lib/connect/payout-gate-copy.ts
var MESSAGES = {
	NOT_STARTED: "Set up payouts to get paid. Your auctions will not open until payouts are set up.",
	INCOMPLETE: "Finish payout setup. Your auctions will not open until it is complete.",
	RESTRICTED: "Payouts need attention. Fix your payout details so your auctions can open and you can be paid."
};
var PROOFS_SENTENCE = "You cannot be paid for an approved proof until payouts are set up.";
function payoutGateMessage(status, context) {
	if (status === "READY") return null;
	if (context === "proofs") return `${MESSAGES[status]} ${PROOFS_SENTENCE}`;
	return MESSAGES[status];
}
//#endregion
//#region src/lib/connect/payout-hold-copy.ts
var ACTIONS = {
	NOT_STARTED: "Set up payouts",
	INCOMPLETE: "Continue setup",
	RESTRICTED: "Fix payout details"
};
function auctionsLabel(count) {
	return count === 1 ? "1 auction" : `${count} auctions`;
}
function payoutHoldMessage(kind, auctionCount) {
	const label = auctionsLabel(auctionCount);
	if (kind === "AWAITING_OPEN") return `${label} waiting to open until payouts are ready.`;
	return `${label} sold. Your payout is on hold until payouts are ready.`;
}
function payoutHoldActionLabel(status) {
	if (status === "READY") return null;
	return ACTIONS[status];
}
//#endregion
//#region src/lib/connect/PayoutCtaLink.svelte
function PayoutCtaLink($$renderer, $$props) {
	let { label } = $$props;
	$$renderer.push(`<a${attr_class(`inline-block shrink-0 text-center no-underline ${stringify(PRIMARY_BUTTON_CLASS)}`)} href="/account/payouts">${escape_html(label)}</a>`);
}
//#endregion
export { payoutGateMessage as i, payoutHoldActionLabel as n, payoutHoldMessage as r, PayoutCtaLink as t };

//# sourceMappingURL=PayoutCtaLink.js.map