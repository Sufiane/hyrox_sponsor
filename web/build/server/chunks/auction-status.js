import { a as BADGE_WARN_CLASS, i as BADGE_SUCCESS_CLASS, r as BADGE_NEUTRAL_CLASS, t as BADGE_BASE_CLASS } from "./ui-classes.js";
//#region src/lib/auctions/auction-status.ts
var LABELS = {
	SCHEDULED: "Upcoming",
	OPEN: "Open",
	CLOSED: "Closed"
};
var BADGE_CLASSES = {
	SCHEDULED: BADGE_WARN_CLASS,
	OPEN: BADGE_SUCCESS_CLASS,
	CLOSED: BADGE_NEUTRAL_CLASS
};
function auctionStatusLabel(status) {
	return LABELS[status];
}
function auctionStatusBadgeClass(status) {
	return `${BADGE_BASE_CLASS} ${BADGE_CLASSES[status]}`;
}
function formatAuctionTime(iso, timezone) {
	const options = {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
		timeZoneName: "short"
	};
	try {
		return new Intl.DateTimeFormat("en-GB", {
			...options,
			timeZone: timezone
		}).format(new Date(iso));
	} catch {
		return new Intl.DateTimeFormat("en-GB", {
			...options,
			timeZone: "UTC"
		}).format(new Date(iso));
	}
}
//#endregion
export { auctionStatusLabel as n, formatAuctionTime as r, auctionStatusBadgeClass as t };

//# sourceMappingURL=auction-status.js.map