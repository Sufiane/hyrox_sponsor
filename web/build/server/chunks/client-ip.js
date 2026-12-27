//#region src/lib/server/client-ip.ts
function resolveClientIp(getClientAddress) {
	try {
		const address = getClientAddress().trim();
		return address === "" ? null : address;
	} catch {
		return null;
	}
}
//#endregion
export { resolveClientIp as t };

//# sourceMappingURL=client-ip.js.map