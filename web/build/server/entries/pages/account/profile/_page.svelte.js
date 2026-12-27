import { d as attr, h as escape_html, i as derived, o as head } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import "../../../../chunks/ui-classes.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson, t as REQUEST_FAILED } from "../../../../chunks/api-result.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
import { t as PageHeader } from "../../../../chunks/PageHeader.js";
import "../../../../chunks/country.js";
import { o as countryOptions } from "../../../../chunks/TrustBadge.js";
//#region src/lib/trust/trust-api.ts
var BANDS = [
	"low",
	"building",
	"good",
	"excellent"
];
function isBand(value) {
	return typeof value === "string" && BANDS.includes(value);
}
function isFactor(value) {
	if (typeof value !== "object" || value === null) return false;
	const factor = value;
	return typeof factor.code === "string" && typeof factor.count === "number" && typeof factor.points === "number";
}
function createTrustApi(baseUrl, authedFetch) {
	return { async fetchTrust() {
		const result = await sendJson(authedFetch, `${baseUrl}/athletes/me/trust`, { method: "GET" });
		if (!result.ok) return result;
		const { score, band, banned, baseScore, factors } = result.value;
		if (!isBand(band) || typeof score !== "number" || typeof banned !== "boolean" || typeof baseScore !== "number" || !Array.isArray(factors) || !factors.every(isFactor)) return REQUEST_FAILED;
		return {
			ok: true,
			value: {
				score,
				band,
				banned,
				baseScore,
				factors
			}
		};
	} };
}
//#endregion
//#region src/lib/trust/authed-trust-api.ts
function authedTrustApi() {
	return createTrustApi("http://localhost:3000", createAuthedFetch({ session }));
}
//#endregion
//#region src/lib/account-profile/account-profile-api.ts
function isSettings(value) {
	if (typeof value !== "object" || value === null) return false;
	const settings = value;
	return (settings.country === null || typeof settings.country === "string") && typeof settings.countryPublic === "boolean";
}
function createAccountProfileApi(baseUrl, authedFetch) {
	const url = `${baseUrl}/athletes/me/profile`;
	async function request(init) {
		const result = await sendJson(authedFetch, url, init);
		if (!result.ok) return result;
		if (!isSettings(result.value)) return REQUEST_FAILED;
		return {
			ok: true,
			value: {
				country: result.value.country,
				countryPublic: result.value.countryPublic
			}
		};
	}
	return {
		get() {
			return request({ method: "GET" });
		},
		update(patch) {
			return request({
				method: "PATCH",
				headers: { "content-type": "application/json" },
				body: JSON.stringify(patch)
			});
		}
	};
}
//#endregion
//#region src/lib/account-profile/authed-account-profile-api.ts
function authedAccountProfileApi() {
	return createAccountProfileApi("http://localhost:3000", createAuthedFetch({ session }));
}
//#endregion
//#region src/lib/account-profile/account-profile-copy.ts
var COUNTRY_HEADING = "Country";
var COUNTRY_LOADING = "Loading your country settings...";
//#endregion
//#region src/lib/account-profile/CountryPanel.svelte
function CountryPanel($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api } = $$props;
		countryOptions();
		derived(() => false);
		$$renderer.push(`<section class="flex flex-col gap-3" aria-labelledby="country-heading"><h2 id="country-heading" class="text-base font-medium">${escape_html(COUNTRY_HEADING)}</h2> `);
		$$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">${escape_html(COUNTRY_LOADING)}</p>`);
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/lib/trust/TrustScorePanel.svelte
function TrustScorePanel($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { api } = $$props;
		$$renderer.push(`<section class="flex flex-col gap-4" aria-labelledby="trust-heading"><h2 id="trust-heading" class="text-base font-medium">Trust score</h2> `);
		$$renderer.push(`<!--[0--><p role="status" class="text-sm text-ink-soft">Loading your trust score...</p>`);
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/routes/account/profile/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedTrustApi();
		const profileApi = authedAccountProfileApi();
		head("o4r94m", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Profile</title>`);
			});
		});
		AuthGate($$renderer, {
			session,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<div class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink">`);
				PageHeader($$renderer, {
					eyebrow: "Your account",
					title: "Profile",
					children: ($$renderer) => {
						if (session.athlete != null) $$renderer.push(`<!--[0--><p class="text-sm font-medium">${escape_html(session.athlete.name)}</p> <p class="text-sm text-ink-soft">${escape_html(session.athlete.email)}</p> <p class="text-sm"><a class="underline"${attr("href", `/athletes/${encodeURIComponent(session.athlete.id)}`)}>View public profile</a></p>`);
						else $$renderer.push("<!--[-1-->");
						$$renderer.push(`<!--]-->`);
					},
					$$slots: { default: true }
				});
				$$renderer.push(`<!----> `);
				TrustScorePanel($$renderer, { api });
				$$renderer.push(`<!----> `);
				CountryPanel($$renderer, { api: profileApi });
				$$renderer.push(`<!----></div>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map