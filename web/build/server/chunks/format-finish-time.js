//#region src/lib/results/division-label.ts
var LABELS = {
	SINGLE_OPEN_MEN: "Singles Open Men",
	SINGLE_OPEN_WOMEN: "Singles Open Women",
	SINGLE_PRO_MEN: "Singles Pro Men",
	SINGLE_PRO_WOMEN: "Singles Pro Women",
	DOUBLES_OPEN_MEN: "Doubles Open Men",
	DOUBLES_OPEN_WOMEN: "Doubles Open Women",
	DOUBLES_OPEN_MIXED: "Doubles Open Mixed",
	DOUBLES_PRO_MEN: "Doubles Pro Men",
	DOUBLES_PRO_WOMEN: "Doubles Pro Women",
	RELAY_MEN: "Relay Men",
	RELAY_WOMEN: "Relay Women",
	RELAY_MIXED: "Relay Mixed"
};
function divisionLabel(code) {
	return LABELS[code] ?? code;
}
//#endregion
//#region src/lib/results/format-finish-time.ts
var SECONDS_PER_HOUR = 3600;
var SECONDS_PER_MINUTE = 60;
function pad(value) {
	return String(value).padStart(2, "0");
}
function formatFinishTime(totalSeconds) {
	const hours = Math.floor(totalSeconds / SECONDS_PER_HOUR);
	const minutes = Math.floor(totalSeconds % SECONDS_PER_HOUR / SECONDS_PER_MINUTE);
	const seconds = totalSeconds % SECONDS_PER_MINUTE;
	return `${hours}:${pad(minutes)}:${pad(seconds)}`;
}
//#endregion
export { divisionLabel as n, formatFinishTime as t };

//# sourceMappingURL=format-finish-time.js.map