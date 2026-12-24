import { n as sendJson } from "./api-result.js";
//#region src/lib/bidder/bidder-api.ts
function bidderHeaders(token) {
	const headers = { "content-type": "application/json" };
	if (token != null) headers["x-bidder-token"] = token;
	return headers;
}
function createBidderApi(baseUrl, fetchImpl) {
	return {
		createSetupIntent(email, token) {
			return sendJson(fetchImpl, `${baseUrl}/bidders/setup-intents`, {
				method: "POST",
				headers: bidderHeaders(token),
				body: JSON.stringify({ email })
			});
		},
		reissueToken(setupIntentClientSecret, token) {
			return sendJson(fetchImpl, `${baseUrl}/bidders/tokens`, {
				method: "POST",
				headers: bidderHeaders(token),
				body: JSON.stringify({ setupIntentClientSecret })
			});
		},
		requestRecovery(email) {
			return sendJson(fetchImpl, `${baseUrl}/bidders/recovery-requests`, {
				method: "POST",
				headers: bidderHeaders(null),
				body: JSON.stringify({ email })
			});
		},
		redeemRecovery(token) {
			return sendJson(fetchImpl, `${baseUrl}/bidders/recovery-redemptions`, {
				method: "POST",
				headers: bidderHeaders(null),
				body: JSON.stringify({ token })
			});
		}
	};
}
//#endregion
//#region src/lib/bidder/bidder-token-store.ts
var STORAGE_KEY = "bidder-token";
function parseStored(raw) {
	if (raw == null) return null;
	try {
		const parsed = JSON.parse(raw);
		if (typeof parsed.token === "string" && typeof parsed.expiresAtMs === "number") return {
			token: parsed.token,
			expiresAtMs: parsed.expiresAtMs
		};
	} catch {
		return null;
	}
	return null;
}
function readStorage(storage) {
	try {
		return parseStored(storage?.getItem(STORAGE_KEY) ?? null);
	} catch {
		return null;
	}
}
function wipeStorage(storage) {
	try {
		storage?.removeItem(STORAGE_KEY);
	} catch {
		return;
	}
}
function writeStorage(storage, stored) {
	try {
		storage?.setItem(STORAGE_KEY, JSON.stringify(stored));
	} catch {
		return;
	}
}
function createBidderTokenStore(storage, now) {
	let memory = null;
	const clear = () => {
		memory = null;
		wipeStorage(storage);
	};
	return {
		get() {
			const current = memory ?? readStorage(storage);
			if (current == null) return null;
			if (current.expiresAtMs <= now()) {
				clear();
				return null;
			}
			memory = current;
			return current.token;
		},
		set(token, expiresAt) {
			const expiresAtMs = Date.parse(expiresAt);
			if (Number.isNaN(expiresAtMs)) {
				clear();
				return;
			}
			memory = {
				token,
				expiresAtMs
			};
			writeStorage(storage, memory);
		},
		clear
	};
}
//#endregion
export { createBidderApi as n, createBidderTokenStore as t };

//# sourceMappingURL=bidder-token-store.js.map