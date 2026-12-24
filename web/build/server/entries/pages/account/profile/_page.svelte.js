import { d as attr, f as clsx, m as escape_html, o as head, t as attr_class } from "../../../../chunks/server2.js";
import "../../../../chunks/index-server.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson, t as REQUEST_FAILED } from "../../../../chunks/api-result.js";
import { h as PAGE_TITLE_CLASS, u as EYEBROW_DARK_CLASS } from "../../../../chunks/ui-classes.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
import "../../../../chunks/TrustBadge.js";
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
		head("o4r94m", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Profile</title>`);
			});
		});
		AuthGate($$renderer, {
			session,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<main class="mx-auto flex max-w-md flex-col gap-6 p-6 text-ink"><header class="flex flex-col gap-1"><p class="text-sm"><a class="underline" href="/">Home</a></p> <p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Your account</p> <h1${attr_class(clsx(PAGE_TITLE_CLASS))}>Profile</h1> `);
				if (session.athlete != null) $$renderer.push(`<!--[0--><p class="text-sm font-medium">${escape_html(session.athlete.name)}</p> <p class="text-sm text-ink-soft">${escape_html(session.athlete.email)}</p> <p class="text-sm"><a class="underline"${attr("href", `/athletes/${encodeURIComponent(session.athlete.id)}`)}>View public profile</a></p>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></header> `);
				TrustScorePanel($$renderer, { api });
				$$renderer.push(`<!----></main>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map