export const CONSTANTS = {
	REFRESH_TOKEN_KEY: "REFRESH_TOKEN_LS_KEY",
	REFRESH_TOKEN_EXPIRY_KEY: "REFRESH_TOKEN_EXPIRY_LS_KEY",
	DB_NAME: "PayobillsLiteDB",

	BILL_STATEMENTS_KEY_PREFIX: "billStatements__bill_",
	PAYOBILLS: "Payobills",
	PAYOBILLS_LITE: "Payobills Lite",

	// Web Share Target: the service worker stashes a shared PDF here, then
	// redirects to SHARE_STATEMENT_PAGE which picks it up.
	SHARE_TARGET_PATH: "/share-target",
	SHARE_TARGET_CACHE: "share-target",
	SHARED_STATEMENT_KEY: "/share-target/statement",
	SHARE_STATEMENT_PAGE: "/bills/share-statement",
};
