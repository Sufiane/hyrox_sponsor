//#region src/lib/athletes/format-dollars.ts
var CENTS_PER_DOLLAR = 100;
var FORMATTER = new Intl.NumberFormat("en-US", {
	style: "currency",
	currency: "USD",
	maximumFractionDigits: 0
});
function formatDollars(cents) {
	return FORMATTER.format(Math.floor(cents / CENTS_PER_DOLLAR));
}
function hasWholeDollars(cents) {
	return cents >= CENTS_PER_DOLLAR;
}
//#endregion
export { hasWholeDollars as n, formatDollars as t };

//# sourceMappingURL=format-dollars.js.map