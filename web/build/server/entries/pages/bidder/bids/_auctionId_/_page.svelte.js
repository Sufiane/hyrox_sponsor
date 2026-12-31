import { a as ensure_array_like, f as attr, g as escape_html, i as derived, l as stringify, o as head, p as clsx, t as attr_class } from "../../../../../chunks/server2.js";
import { n as tick } from "../../../../../chunks/index-server.js";
import { D as SECONDARY_BUTTON_CLASS, T as PRIMARY_BUTTON_CLASS, _ as HINT_CLASS, b as LINK_CLASS, c as BANNER_WARN_CLASS, f as EYEBROW_CLASS, g as HERO_CLASS, m as FOCUS_RING_CLASS, o as BANNER_DANGER_CLASS, u as CARD_CLASS, v as INPUT_CLASS, y as LABEL_CLASS } from "../../../../../chunks/ui-classes.js";
import { n as sendJson } from "../../../../../chunks/api-result.js";
import { t as Breadcrumbs } from "../../../../../chunks/Breadcrumbs.js";
import { t as BODY_ZONE_LABELS } from "../../../../../chunks/body-zone-labels.js";
import { t as formatCents } from "../../../../../chunks/format-cents.js";
import { t as createBrowserBidderSession } from "../../../../../chunks/bidder-session.js";
import { a as formatPortalDateTime, c as createBidderPortalApi, i as formatPortalDate, l as BidderGate, n as proofCopy, o as loadPortalState, r as standingCopy, s as TOKEN_REQUIRED, t as disputeCopy } from "../../../../../chunks/standing-copy.js";
//#region src/lib/bidder-portal/AuctionResultSummary.svelte
function AuctionResultSummary($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { detail } = $$props;
		const copy = derived(() => standingCopy(detail.standing));
		$$renderer.push(`<section aria-labelledby="result-heading"${attr_class(`${stringify(CARD_CLASS)} flex flex-col gap-3`)}><div class="flex flex-wrap items-center justify-between gap-2"><h2 id="result-heading" class="text-lg font-black tracking-tight uppercase">Your result</h2> <span${attr_class(clsx(copy().badgeClass))}>${escape_html(copy().label)}</span></div> <p class="text-sm">${escape_html(copy().hint)}</p> <p class="text-sm text-ink-soft">${escape_html(detail.currentBidCents == null ? "No current price." : `Current price ${formatCents(detail.currentBidCents)}.`)}
    ${escape_html(detail.auctionStatus === "CLOSED" ? "Closed" : "Closes")}
    ${escape_html(formatPortalDateTime(detail.closeAt))}.</p> `);
		if (detail.myBids.length > 0) {
			$$renderer.push(`<!--[0--><div class="flex flex-col gap-1"><h3 class="text-sm font-medium">Your bids</h3> <ol class="flex flex-col divide-y divide-line"><!--[-->`);
			const each_array = ensure_array_like(detail.myBids);
			for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
				let bid = each_array[$$index];
				$$renderer.push(`<li class="flex flex-wrap items-center justify-between gap-x-3 py-2 text-sm"><span class="font-bold tabular-nums">${escape_html(formatCents(bid.amountCents))}</span> <span class="text-ink-soft">${escape_html(formatPortalDateTime(bid.placedAt))}</span></li>`);
			}
			$$renderer.push(`<!--]--></ol></div>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <a${attr_class(`inline-flex min-h-11 items-center self-start text-sm font-medium ${stringify(LINK_CLASS)}`)}${attr("href", `/auctions/${encodeURIComponent(detail.auctionId)}`)}>View public auction page</a></section>`);
	});
}
//#endregion
//#region src/lib/bidder-portal/dispute-api.ts
function createDisputeApi(baseUrl, fetchImpl) {
	return { async raiseDispute(auctionId, reason, token) {
		if (token == null) return TOKEN_REQUIRED;
		return sendJson(fetchImpl, `${baseUrl}/auctions/${encodeURIComponent(auctionId)}/disputes`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"x-bidder-token": token
			},
			body: JSON.stringify({ reason: reason.trim() })
		});
	} };
}
//#endregion
//#region src/lib/bidder-portal/DisputeForm.svelte
function DisputeForm($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		const MAX_LENGTH = 1e3;
		let { raise, onraised, onrefresh, onsignedout } = $$props;
		let reason = "";
		const blank = derived(() => reason.trim() === "");
		$$renderer.push(`<form class="flex flex-col gap-3" novalidate=""><p${attr_class(clsx(BANNER_WARN_CLASS))}>Raising a dispute pauses payout to the athlete while staff review it. Only raise one if something is wrong.</p> <div class="flex flex-col gap-1"><label${attr_class(clsx(LABEL_CLASS))} for="dispute-reason">What went wrong?</label> <textarea id="dispute-reason"${attr_class(`${stringify(INPUT_CLASS)} min-h-32 text-base`)}${attr("maxlength", MAX_LENGTH)} rows="5"${attr("aria-invalid", false)}${attr("aria-describedby", "dispute-hint")}>`);
		const $$body = escape_html(reason);
		if ($$body) $$renderer.push(`${$$body}`);
		$$renderer.push(`</textarea> <div class="flex justify-between gap-3"><p id="dispute-hint"${attr_class(clsx(HINT_CLASS))}>Be specific. Staff read this before deciding.</p> <p${attr_class(clsx(HINT_CLASS))} aria-hidden="true">${escape_html(0)}/1000</p></div></div> <div role="alert">`);
		$$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> <button${attr_class(`${stringify(PRIMARY_BUTTON_CLASS)} min-h-11 self-start`)} type="submit"${attr("disabled", blank(), true)}>${escape_html("Raise dispute")}</button></form>`);
	});
}
//#endregion
//#region src/lib/bidder-portal/DisputeSection.svelte
function DisputeSection($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { dispute, canRaiseDispute, raise, onraised, onrefresh, onsignedout } = $$props;
		const copy = derived(() => dispute == null ? null : disputeCopy(dispute.state));
		let notice = null;
		let retry = null;
		async function sync(reload, message) {
			notice = null;
			retry = null;
			if (!await reload()) {
				retry = () => sync(reload, message);
				return;
			}
			notice = message;
			await /* @__PURE__ */ tick();
		}
		$$renderer.push(`<section aria-labelledby="dispute-heading"${attr_class(`${stringify(CARD_CLASS)} flex flex-col gap-3`)}><h2 id="dispute-heading" class="text-lg font-black tracking-tight uppercase">Dispute</h2> <div role="status" tabindex="-1"${attr_class(`flex flex-col gap-2 ${stringify(FOCUS_RING_CLASS)}`)}>`);
		if (dispute != null && copy() != null) {
			$$renderer.push(`<!--[0--><div class="flex flex-wrap items-center gap-2"><span${attr_class(clsx(copy().badgeClass))}>${escape_html(copy().label)}</span></div> <p class="text-sm">${escape_html(copy().hint)}</p> <p class="text-sm text-ink-soft">Raised on ${escape_html(formatPortalDate(dispute.raisedAt))}`);
			if (dispute.resolvedAt != null) $$renderer.push(`<!--[0-->, resolved on ${escape_html(formatPortalDate(dispute.resolvedAt))}`);
			else $$renderer.push("<!--[-1-->");
			$$renderer.push(`<!--]-->.</p>`);
		} else if (!canRaiseDispute) $$renderer.push(`<!--[1--><p class="text-sm text-ink-soft">You can raise a dispute once the proof is approved and no dispute is open.</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (notice != null) $$renderer.push(`<!--[0--><p class="text-sm font-medium">${escape_html(notice)}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></div> `);
		if (retry != null) $$renderer.push(`<!--[0--><div class="flex flex-col items-start gap-2"><p role="alert"${attr_class(clsx(BANNER_DANGER_CLASS))}>We could not refresh this page. Your changes may not show yet.</p> <button${attr_class(`${stringify(SECONDARY_BUTTON_CLASS)} min-h-11`)} type="button">Try again</button></div>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> `);
		if (canRaiseDispute) {
			$$renderer.push("<!--[0-->");
			DisputeForm($$renderer, {
				raise,
				onraised: () => void sync(onraised, null),
				onrefresh: (message) => void sync(onrefresh, message),
				onsignedout
			});
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/lib/bidder-portal/ProofStatus.svelte
function ProofStatus($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { proof, standing } = $$props;
		const NOT_SUBMITTED = {
			label: "No proof submitted",
			hint: "The athlete did not submit proof in time, so your hold was released and you were refunded."
		};
		const notSubmitted = derived(() => proof.state === "none" && standing === "refunded");
		const stateCopy = derived(() => proofCopy(proof.state));
		const copy = derived(() => notSubmitted() ? {
			...stateCopy(),
			...NOT_SUBMITTED
		} : stateCopy());
		const mediaText = derived(() => proof.mediaKind === "VIDEO" ? "video" : "photo");
		const detail = derived(() => {
			if (notSubmitted()) return null;
			if (proof.state === "none") return proof.deadlineAt == null ? null : `Due by ${formatPortalDateTime(proof.deadlineAt)}.`;
			if (proof.state === "approved" && proof.reviewedAt != null) return `Approved on ${formatPortalDate(proof.reviewedAt)}.`;
			if (proof.state === "rejected") return proof.reviewedAt == null ? null : `Rejected on ${formatPortalDate(proof.reviewedAt)}.`;
			if (proof.submittedAt != null) return `Received on ${formatPortalDate(proof.submittedAt)} (${mediaText()}).`;
			return null;
		});
		$$renderer.push(`<section aria-labelledby="proof-heading"${attr_class(`${stringify(CARD_CLASS)} flex flex-col gap-2`)}><div class="flex flex-wrap items-center justify-between gap-2"><h2 id="proof-heading" class="text-lg font-black tracking-tight uppercase">Proof</h2> <span${attr_class(clsx(copy().badgeClass))}>${escape_html(copy().label)}</span></div> <p class="text-sm">${escape_html(copy().hint)}</p> `);
		if (detail() != null) $$renderer.push(`<!--[0--><p class="text-sm text-ink-soft">${escape_html(detail())}</p>`);
		else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--></section>`);
	});
}
//#endregion
//#region src/routes/bidder/bids/[auctionId]/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const session = createBrowserBidderSession();
		const portal = createBidderPortalApi(session.baseUrl, fetch);
		const disputes = createDisputeApi(session.baseUrl, fetch);
		let state = { kind: "loading" };
		let requestId = 0;
		const detail = derived(() => state.kind === "ready" ? state.value : null);
		const zoneLabel = derived(() => detail() == null ? "Auction" : BODY_ZONE_LABELS[detail().zone] ?? detail().zone);
		const proof = derived(() => detail() != null && (detail().standing === "won" || detail().standing === "refunded") ? detail().proof : null);
		const showDispute = derived(() => detail() != null && (detail().dispute != null || proof() != null && !(proof().state === "none" && detail().standing === "refunded")));
		async function load(showLoading) {
			requestId += 1;
			const current = requestId;
			if (showLoading) state = { kind: "loading" };
			const next = await loadPortalState(session.tokenStore, (token) => portal.getAuction(data.auctionId, token));
			if (current !== requestId) return true;
			if (!showLoading && next.kind === "error") return false;
			state = next;
			return next.kind !== "error";
		}
		function raise(reason) {
			return disputes.raiseDispute(data.auctionId, reason, session.tokenStore.get());
		}
		function signOut() {
			session.tokenStore.clear();
			state = {
				kind: "signed_out",
				expired: true
			};
		}
		head("1cfbvox", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>${escape_html(zoneLabel())} | My bids</title>`);
			});
			$$renderer.push(`<meta name="robots" content="noindex"/> <meta name="referrer" content="no-referrer"/>`);
		});
		$$renderer.push(`<div class="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-6 text-ink sm:px-6">`);
		Breadcrumbs($$renderer, { items: [{
			label: "My bids",
			href: "/bidder/bids"
		}, { label: zoneLabel() }] });
		$$renderer.push(`<!----> <header${attr_class(`${stringify(HERO_CLASS)} flex flex-col gap-2`)}><p${attr_class(clsx(EYEBROW_CLASS))}>${escape_html(detail()?.race.name ?? "Guest bidder")}</p> <h1 class="text-2xl font-black tracking-tight uppercase">${escape_html(detail() == null ? "Bid result" : `${zoneLabel()} - ${detail().athlete.displayName}`)}</h1></header> `);
		{
			function notFound($$renderer) {
				$$renderer.push(`<section class="flex flex-col items-start gap-3" aria-labelledby="not-found-heading"><h2 id="not-found-heading" class="text-lg font-black tracking-tight uppercase">Auction not found</h2> <p class="text-sm text-ink-soft">We could not find that auction among your bids.</p> <a${attr_class(`inline-flex min-h-11 items-center font-medium ${stringify(LINK_CLASS)}`)} href="/bidder/bids">Back to my bids</a></section>`);
			}
			BidderGate($$renderer, {
				state,
				recoveryApi: session.api,
				onretry: () => void load(true),
				notFound,
				children: ($$renderer) => {
					if (detail() != null) {
						$$renderer.push("<!--[0-->");
						AuctionResultSummary($$renderer, { detail: detail() });
						$$renderer.push(`<!----> `);
						if (proof() != null) {
							$$renderer.push("<!--[0-->");
							ProofStatus($$renderer, {
								proof: proof(),
								standing: detail().standing
							});
						} else $$renderer.push("<!--[-1-->");
						$$renderer.push(`<!--]--> `);
						if (showDispute()) {
							$$renderer.push("<!--[0-->");
							DisputeSection($$renderer, {
								dispute: detail().dispute,
								canRaiseDispute: detail().canRaiseDispute,
								raise,
								onraised: () => load(false),
								onrefresh: () => load(false),
								onsignedout: signOut
							});
						} else $$renderer.push("<!--[-1-->");
						$$renderer.push(`<!--]-->`);
					} else $$renderer.push("<!--[-1-->");
					$$renderer.push(`<!--]-->`);
				},
				$$slots: {
					notFound: true,
					default: true
				}
			});
		}
		$$renderer.push(`<!----></div>`);
	});
}
//#endregion
export { _page as default };

//# sourceMappingURL=_page.svelte.js.map