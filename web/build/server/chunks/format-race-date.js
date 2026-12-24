//#region src/lib/results/format-race-date.ts
function format(iso, timeZone) {
	return new Intl.DateTimeFormat("en-GB", {
		timeZone,
		day: "numeric",
		month: "long",
		year: "numeric"
	}).format(new Date(iso));
}
function formatRaceDate(iso, timezone) {
	try {
		return format(iso, timezone);
	} catch {
		return format(iso, "UTC");
	}
}
//#endregion
export { formatRaceDate as t };

//# sourceMappingURL=format-race-date.js.map