import { a as ensure_array_like, d as attr, f as clsx, i as derived, m as escape_html, o as head, t as attr_class } from "../../../../chunks/server2.js";
import { t as session } from "../../../../chunks/session.svelte.js";
import { n as goto } from "../../../../chunks/navigation.js";
import { t as createAuthedFetch } from "../../../../chunks/authed-fetch.js";
import { n as sendJson } from "../../../../chunks/api-result.js";
import { t as authedConnectApi } from "../../../../chunks/authed-connect-api.js";
import { a as BADGE_WARN_CLASS, f as INPUT_CLASS, g as PRIMARY_BUTTON_CLASS, h as PAGE_TITLE_CLASS, i as BADGE_SUCCESS_CLASS, n as BADGE_DANGER_CLASS, p as LABEL_CLASS, r as BADGE_NEUTRAL_CLASS, t as BADGE_BASE_CLASS, u as EYEBROW_DARK_CLASS } from "../../../../chunks/ui-classes.js";
import { t as PayoutGateBanner } from "../../../../chunks/PayoutGateBanner.js";
import "../../../../chunks/auth-classes.js";
import { t as AuthGate } from "../../../../chunks/AuthGate.js";
import { t as formatRaceDate } from "../../../../chunks/format-race-date.js";
import { t as BODY_ZONE_LABELS } from "../../../../chunks/body-zone-labels.js";
//#region src/lib/proofs/proof-api.ts
function jsonPost(body) {
	return {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify(body)
	};
}
function createProofApi(baseUrl, authedFetch) {
	const auctionPath = (auctionId) => `${baseUrl}/athlete/auctions/${encodeURIComponent(auctionId)}/proof`;
	return {
		listOwn() {
			return sendJson(authedFetch, `${baseUrl}/athlete/proofs`, { method: "GET" });
		},
		requestUpload(auctionId, request) {
			return sendJson(authedFetch, `${auctionPath(auctionId)}/upload-url`, jsonPost(request));
		},
		confirm(auctionId, key) {
			return sendJson(authedFetch, auctionPath(auctionId), jsonPost({ key }));
		}
	};
}
//#endregion
//#region src/lib/proofs/authed-proof-api.ts
function authedProofApi() {
	return createProofApi("http://localhost:3000", createAuthedFetch({ session }));
}
//#endregion
//#region src/lib/proofs/proof-errors.ts
var MESSAGES = {
	auction_not_found: "We could not find that sponsorship on your account.",
	athlete_banned: "This account is suspended.",
	proof_not_awaiting: "This sponsorship is not waiting for proof.",
	race_not_started: "The race has not started yet. You can upload proof once it has.",
	proof_deadline_passed: "The deadline for this proof has passed.",
	proof_already_approved: "This proof is already approved and cannot be replaced.",
	proof_media_type_unsupported: "Use a JPEG, PNG or WebP photo, or an MP4 or MOV video.",
	proof_media_too_large: "That file is too large. Photos can be up to 10 MB and videos up to 150 MB.",
	proof_key_invalid: "The upload could not be matched. Choose the file and try again.",
	proof_object_missing: "The upload did not finish. Choose the file and try again.",
	proof_state_changed: "This proof changed while you were uploading. Reload the page and try again.",
	validation_failed: "Check the file and try again.",
	not_authenticated: "Sign in again to continue.",
	upload_failed: "The upload did not finish. Check your connection and try again.",
	request_failed: "We could not reach the server. Check your connection and try again."
};
function proofErrorMessage(code, status) {
	if (status === 429) return "Too many attempts. Wait a minute and try again.";
	return MESSAGES[code] ?? "Something went wrong. Try again.";
}
//#endregion
//#region src/lib/proofs/deadline-label.ts
var MINUTE = 6e4;
var HOUR = 60 * MINUTE;
var DAY = 24 * HOUR;
function unit(count, name) {
	return `${count} ${name}${count === 1 ? "" : "s"}`;
}
function deadlineLabel(deadlineIso, now) {
	const remaining = new Date(deadlineIso).getTime() - now.getTime();
	if (remaining <= 0) return {
		text: "Deadline passed",
		passed: true
	};
	const days = Math.floor(remaining / DAY);
	const hours = Math.floor(remaining % DAY / HOUR);
	const minutes = Math.floor(remaining % HOUR / MINUTE);
	if (days > 0) return {
		text: `${unit(days, "day")} ${unit(hours, "hour")} left`,
		passed: false
	};
	if (hours > 0) return {
		text: `${unit(hours, "hour")} ${unit(minutes, "minute")} left`,
		passed: false
	};
	if (minutes > 0) return {
		text: `${unit(minutes, "minute")} left`,
		passed: false
	};
	return {
		text: "Less than a minute left",
		passed: false
	};
}
//#endregion
//#region ../shared/src/proof-media.ts
var PROOF_PHOTO_CONTENT_TYPES = [
	"image/jpeg",
	"image/png",
	"image/webp"
];
var PROOF_VIDEO_CONTENT_TYPES = ["video/mp4", "video/quicktime"];
//#endregion
//#region src/lib/proofs/proof-media-check.ts
var PROOF_ACCEPT = [...PROOF_PHOTO_CONTENT_TYPES, ...PROOF_VIDEO_CONTENT_TYPES].join(",");
//#endregion
//#region src/lib/proofs/ProofUploadForm.svelte
function ProofUploadForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { auctionId, api, onSubmitted } = $$props;
		proofErrorMessage("proof_media_type_unsupported"), proofErrorMessage("proof_media_too_large");
		const inputId = derived(() => `proof-file-${auctionId}`);
		const pending = derived(() => false);
		const buttonLabel = derived(() => "Upload proof");
		$$renderer.push(`<form class="flex flex-col gap-3" novalidate=""><div class="flex flex-col gap-1"><label${attr("for", inputId())}${attr_class(clsx(LABEL_CLASS))}>Photo or video</label> <input${attr("id", inputId())}${attr_class(`${INPUT_CLASS} text-sm`)} type="file"${attr("accept", PROOF_ACCEPT)}${attr("disabled", pending(), true)}${attr("aria-describedby", `${inputId()}-help`)}/> <p${attr("id", `${inputId()}-help`)} class="text-sm text-ink-soft">JPEG, PNG or WebP photo up to 10 MB, or MP4 or MOV video up to 150 MB. Only staff can see it.</p></div> `);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <div role="alert">`);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <button type="submit"${attr_class(`${PRIMARY_BUTTON_CLASS} w-fit`)}${attr("disabled", pending(), true)}>${escape_html(buttonLabel())}</button></form>`);
	});
}
//#endregion
//#region src/lib/proofs/ProofList.svelte
function ProofList($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { items, api, onChanged, now = /* @__PURE__ */ new Date() } = $$props;
		const BADGES = {
			NONE: {
				label: "Proof needed",
				classes: BADGE_WARN_CLASS
			},
			PENDING: {
				label: "Awaiting review",
				classes: BADGE_NEUTRAL_CLASS
			},
			REJECTED: {
				label: "Rejected",
				classes: BADGE_DANGER_CLASS
			},
			APPROVED: {
				label: "Approved",
				classes: BADGE_SUCCESS_CLASS
			}
		};
		function hasStarted(item) {
			return new Date(item.raceDate).getTime() <= now.getTime();
		}
		function canUpload(item, passed) {
			return item.outcome === "AWAITING_PROOF" && !passed && hasStarted(item) && item.proof?.status !== "APPROVED";
		}
		function formatAmountCents(amountCents) {
			return `$${(amountCents / 100).toFixed(2)}`;
		}
		function forfeitedLabel(item) {
			if (item.processingFeeCents == null) return "Refunded";
			return `Refunded — ${formatAmountCents(item.processingFeeCents)} processing fee retained`;
		}
		function badgeFor(item) {
			if (item.outcome === "FORFEITED_FEE") return {
				label: forfeitedLabel(item),
				classes: BADGE_NEUTRAL_CLASS
			};
			return BADGES[item.proof?.status ?? "NONE"];
		}
		if (items.length === 0) $$renderer.push(`<!--[0--><p class="max-w-md text-sm text-ink-soft">No proof is due right now. Sponsorships you win appear here after the race.</p>`);
		else {
			$$renderer.push(`<!--[-1--><ul class="flex flex-col gap-4"><!--[-->`);
			const each_array = ensure_array_like(items);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let item = each_array[$$index];
				const deadline = deadlineLabel(item.proofDeadlineAt, now);
				const badge = badgeFor(item);
				$$renderer.push(`<li class="flex max-w-md flex-col gap-3 rounded border border-line bg-surface p-4 text-ink"><div class="flex flex-wrap items-start justify-between gap-2"><div><h2 class="font-medium">${escape_html(BODY_ZONE_LABELS[item.zone])}</h2> <p class="text-sm text-ink-soft">${escape_html(item.raceName)}, ${escape_html(formatRaceDate(item.raceDate, "UTC"))}</p></div> <span${attr_class(`${BADGE_BASE_CLASS} ${badge.classes}`)}>${escape_html(badge.label)}</span></div> <p${attr_class(`text-sm ${deadline.passed ? "text-danger" : "text-ink"}`)}>${escape_html(deadline.text)}</p> `);
				if (item.proof?.status === "REJECTED") {
					$$renderer.push(`<!--[0--><p class="text-sm">Reason: ${escape_html(item.proof.rejectionReason ?? "No reason given.")} `);
					if (!deadline.passed) $$renderer.push(`<!--[0-->Upload a new file to try again.`);
					else $$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]--></p>`);
				} else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> `);
				if (!hasStarted(item) && item.proof?.status !== "APPROVED") $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">Uploads open at race start, ${escape_html(formatRaceDate(item.raceDate, "UTC"))}.</p>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> `);
				if (item.proof?.status === "PENDING" && canUpload(item, deadline.passed)) $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">Uploading a new file replaces the one under review.</p>`);
				else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--> `);
				if (canUpload(item, deadline.passed)) {
					$$renderer.push("<!--[0-->");
					ProofUploadForm($$renderer, {
						auctionId: item.auctionId,
						api,
						onSubmitted: onChanged
					});
				} else $$renderer.push("<!--[-1-->");
				$$renderer.push(`<!--]--></li>`);
			}
			$$renderer.push(`<!--]--></ul>`);
		}
		$$renderer.push(`<!--]-->`);
	});
}
//#endregion
//#region src/routes/account/proofs/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const api = authedProofApi();
		const connectApi = authedConnectApi();
		let items = null;
		let loadError = null;
		async function loadProofs() {
			loadError = null;
			try {
				const result = await api.listOwn();
				if (result.ok) items = result.value.items;
				else loadError = proofErrorMessage(result.code, result.status);
			} catch {
				loadError = proofErrorMessage("request_failed");
			}
		}
		head("p125g4", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Sponsorship proof</title>`);
			});
		});
		AuthGate($$renderer, {
			session,
			goto,
			children: ($$renderer) => {
				$$renderer.push(`<main class="mx-auto flex max-w-4xl flex-col gap-6 p-6 text-ink"><header class="flex flex-col gap-1"><p class="text-sm"><a class="underline" href="/">Home</a></p> <p${attr_class(clsx(EYEBROW_DARK_CLASS))}>Your account</p> <h1${attr_class(clsx(PAGE_TITLE_CLASS))}>Sponsorship proof</h1> `);
				PayoutGateBanner($$renderer, {
					api: connectApi,
					context: "proofs"
				});
				$$renderer.push(`<!----> <p class="max-w-md text-sm text-ink-soft">Upload a photo or video showing the sponsor on your body at the race.</p></header> `);
				if (loadError != null) $$renderer.push(`<!--[0--><p role="alert" class="text-sm text-danger">${escape_html(loadError)}</p>`);
				else if (items == null) $$renderer.push(`<!--[1--><p role="status" class="text-sm text-ink-soft">Loading your sponsorships...</p>`);
				else {
					$$renderer.push("<!--[-1-->");
					ProofList($$renderer, {
						items,
						api,
						onChanged: () => void loadProofs()
					});
				}
				$$renderer.push(`<!--]--></main>`);
			},
			$$slots: { default: true }
		});
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map