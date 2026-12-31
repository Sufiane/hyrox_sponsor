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
export { parseDollarsToCents as n, formatCents as t };

//# sourceMappingURL=format-cents.js.map