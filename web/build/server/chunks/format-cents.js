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
//#region src/lib/auctions/format-cents.ts
var WHOLE_FORMAT = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
	minimumFractionDigits: 0,
	maximumFractionDigits: 0
});
var CENTS_FORMAT = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD"
});
var DOLLARS_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$|^\.(\d{1,2})$/;
function formatCents(cents) {
	return cents % 100 === 0 ? WHOLE_FORMAT.format(cents / 100) : CENTS_FORMAT.format(cents / 100);
}
function parseDollarsToCents(text) {
	const match = DOLLARS_PATTERN.exec(text.replace(/[\s,]/g, ""));
	if (match == null) return null;
	const dollars = Number(match[1] ?? "0");
	const centsText = (match[2] ?? match[3] ?? "").padEnd(2, "0");
	const cents = dollars * 100 + Number(centsText === "" ? "0" : centsText);
	if (cents <= 0 || !Number.isSafeInteger(cents)) return null;
	return cents;
}
//#endregion
export { formatAuctionTime as a, auctionStatusLabel as i, parseDollarsToCents as n, auctionStatusBadgeClass as r, formatCents as t };

//# sourceMappingURL=format-cents.js.map