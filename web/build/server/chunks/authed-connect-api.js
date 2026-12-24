import { t as session } from "./session.svelte.js";
import { t as createAuthedFetch } from "./authed-fetch.js";
import { n as sendJson } from "./api-result.js";
//#region src/lib/connect/connect-api.ts
function parseRequirementsDue(value) {
	if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) return value;
	return null;
}
function isRecord(value) {
	return typeof value === "object" && value !== null;
}
function parseHold(value) {
	if (!isRecord(value)) return null;
	const { kind, raceEntryId, raceName, raceDate, auctionCount, since, deadlineAt } = value;
	if (kind !== "AWAITING_OPEN" && kind !== "AWAITING_PAYOUT" || typeof raceEntryId !== "string" || typeof raceName !== "string" || typeof raceDate !== "string" || typeof auctionCount !== "number" || typeof since !== "string") return null;
	return {
		kind,
		raceEntryId,
		raceName,
		raceDate,
		auctionCount,
		since,
		deadlineAt: typeof deadlineAt === "string" ? deadlineAt : null
	};
}
function parseHolds(value) {
	if (!Array.isArray(value)) return [];
	return value.flatMap((entry) => parseHold(entry) ?? []);
}
function createConnectApi(baseUrl, authedFetch) {
	return {
		async fetchConnectStatus() {
			const result = await sendJson(authedFetch, `${baseUrl}/athletes/me/connect/status`, { method: "GET" });
			if (!result.ok) return result;
			return {
				ok: true,
				value: {
					status: result.value.status,
					requirementsDue: parseRequirementsDue(result.value.requirementsDue)
				}
			};
		},
		async fetchPayoutHolds() {
			const result = await sendJson(authedFetch, `${baseUrl}/athletes/me/connect/holds`, { method: "GET" });
			if (!result.ok) return result;
			return {
				ok: true,
				value: {
					payoutStatus: result.value.payoutStatus,
					holds: parseHolds(result.value.holds)
				}
			};
		},
		requestOnboardingLink() {
			return sendJson(authedFetch, `${baseUrl}/athletes/me/connect/onboarding-link`, { method: "POST" });
		}
	};
}
//#endregion
//#region src/lib/connect/authed-connect-api.ts
function authedConnectApi() {
	return createConnectApi("http://localhost:3000", createAuthedFetch({ session }));
}
//#endregion
export { authedConnectApi as t };

//# sourceMappingURL=authed-connect-api.js.map