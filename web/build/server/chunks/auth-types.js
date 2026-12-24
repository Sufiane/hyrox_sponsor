//#region src/lib/auth/auth-types.ts
var AuthApiError = class extends Error {
	status;
	code;
	constructor(status, code) {
		super(code);
		this.status = status;
		this.code = code;
		this.name = "AuthApiError";
	}
};
var NotAuthenticatedError = class extends Error {
	constructor() {
		super("not_authenticated");
		this.name = "NotAuthenticatedError";
	}
};
//#endregion
export { NotAuthenticatedError as n, AuthApiError as t };

//# sourceMappingURL=auth-types.js.map