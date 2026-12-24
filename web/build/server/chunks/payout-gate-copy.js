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
export { payoutGateMessage as t };

//# sourceMappingURL=payout-gate-copy.js.map