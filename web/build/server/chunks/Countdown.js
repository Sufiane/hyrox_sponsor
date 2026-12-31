import { g as escape_html, i as derived } from "./server2.js";
//#region src/lib/auctions/auction-clock.ts
var SECOND_MS = 1e3;
var MINUTE_S = 60;
var HOUR_S = 3600;
var DAY_S = 86400;
function clockOffsetMs(serverNowIso, receivedAtMs, roundTripMs) {
	return Date.parse(serverNowIso) - (receivedAtMs - roundTripMs / 2);
}
function remainingMs(targetIso, nowMs, offsetMs) {
	return Date.parse(targetIso) - (nowMs + offsetMs);
}
function pad(value) {
	return String(value).padStart(2, "0");
}
function countdownText(ms) {
	if (ms <= 0) return "Closing";
	const totalSeconds = Math.ceil(ms / SECOND_MS);
	const days = Math.floor(totalSeconds / DAY_S);
	const hours = Math.floor(totalSeconds % DAY_S / HOUR_S);
	const minutes = Math.floor(totalSeconds % HOUR_S / MINUTE_S);
	const seconds = totalSeconds % MINUTE_S;
	if (days > 0) return `${days}d ${pad(hours)}h`;
	if (hours > 0) return `${pad(hours)}h ${pad(minutes)}m`;
	if (minutes > 0) return `${pad(minutes)}m ${pad(seconds)}s`;
	return `00:${pad(seconds)}`;
}
//#endregion
//#region src/lib/auctions/Countdown.svelte
function Countdown($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { targetIso, offsetMs, label, now = Date.now } = $$props;
		let announcement = "";
		const remaining = derived(() => {
			return remainingMs(targetIso, now(), offsetMs);
		});
		$$renderer.push(`<div class="flex flex-col gap-1"><span class="text-xs font-bold tracking-wide uppercase">${escape_html(label)}</span> <span aria-hidden="true" class="text-4xl leading-none font-black tabular-nums sm:text-5xl">${escape_html(countdownText(remaining()))}</span> <span role="timer" aria-live="polite" class="sr-only">${escape_html(label)}: ${escape_html(announcement)}</span></div>`);
	});
}
//#endregion
export { clockOffsetMs as n, remainingMs as r, Countdown as t };

//# sourceMappingURL=Countdown.js.map