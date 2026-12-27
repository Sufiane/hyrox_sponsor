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
export { formatFinishTime as t };

//# sourceMappingURL=format-finish-time.js.map