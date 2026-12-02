import { isModuleOn } from "./entitlementService.js";
import OAuthClient from "intuit-oauth";
import { getScopedDb } from "../lib/context.js";
import { httpError, ErrorCodes } from "../types/responses.js";
import { isDifferentCompany, notifyTaxCodeNeeds } from "./qb/qbConnectTaxGuard.js";
import { signQbOAuthState, verifyQbOAuthState } from "./qb/qbOAuthState.js";
import { log } from "./appLogger.js";
import { QbHttpError } from "./qb/qbHttpError.js";
import { notifyQbDisconnected } from "./qb/qbNotify.js";
import { decryptSecret, encryptSecret } from "./crypto.js";
import crypto from "crypto";

// ============================================================================
// QUICKBOOKS TEMPORARILY DISABLED — integration not ready for production.
// While disabled: the /connection status route still answers { connected: false }
// (so every QB consumer cleanly hides its UI), and every other QB route — plus the
// OAuth callback and webhook — short-circuits. To re-enable, flip QB_ENABLED to true.
// ============================================================================
export const QB_ENABLED = true;

function getQBKey(): Buffer {
	const keyHex = process.env.QB_TOKEN_ENCRYPTION_KEY;
	if (!keyHex) {
		throw new Error("QB_TOKEN_ENCRYPTION_KEY is not set in environment variables");
	}
	const keyBuffer = Buffer.from(keyHex, "hex");
	if (keyBuffer.length !== 32) {
		throw new Error("QB_TOKEN_ENCRYPTION_KEY must be 32 bytes (64 hex characters)");
	}
	return keyBuffer;
}

export function realmHash(realmId: string): string {
	return crypto.createHmac("sha256", getQBKey()).update(realmId).digest("hex");
}

export function readRealm(stored: string) {
	return decryptSecret(stored, getQBKey());
}

const QB_ENV = (process.env.QB_ENVIRONMENT ?? "sandbox") as "sandbox" | "production";
export const QB_BASE =
	QB_ENV === "production"
		? "https://quickbooks.api.intuit.com"
		: "https://sandbox-quickbooks.api.intuit.com";

const inFlightRefreshes = new Map<string, Promise<{ accessToken: string; realmId: string }>>();

function makeOAuthClient() {
	return new OAuthClient({
		clientId: process.env.QB_CLIENT_ID!,
		clientSecret: process.env.QB_CLIENT_SECRET!,
		environment: QB_ENV,
		redirectUri: process.env.QB_REDIRECT_URI!,
	});
}

function isAuthGrantExpired(err: unknown): boolean {
	try{
		const error = err as any;
		const hay = [
			error?.error,
			error?.originalMessage,
			error?.message,
			JSON.stringify(error.authResponse?.body ?? error.authResponse)
		].filter(Boolean)
		.join(" ")
		.toLowerCase();
		return hay.includes("invalid_grant");
	}catch(err){
		return false;
	}
}

async function doRefresh(orgId: string): Promise<{ accessToken: string; realmId: string }> {
	const sdb = getScopedDb(orgId);

	const org = await sdb.organization.findUnique({
		where: { id: orgId },
		select: {
			qb_access_token: true,
			qb_refresh_token: true,
			qb_realm_id: true,
			qb_token_expires_at: true,
		}
	});

	if (!org?.qb_refresh_token || !org.qb_realm_id) {
		throw httpError(400, ErrorCodes.VALIDATION_ERROR, "QuickBooks not connected for this organization");
	}

	const expiresAt = org.qb_token_expires_at?.getTime() ?? 0;
	if (org.qb_access_token && expiresAt >= Date.now() + 5 * 60 * 1000) {
		return { accessToken: decryptSecret(org.qb_access_token, getQBKey()), realmId: readRealm(org.qb_realm_id) };
	}

	try{
		const client = makeOAuthClient();
		// Use refreshUsingToken (not setToken + refresh): refresh() runs a local
		// validateToken() that rejects our token because we never persist
		// x_refresh_token_expires_in, so it throws before ever calling Intuit.
		// refreshUsingToken POSTs the refresh token straight to Intuit.
		const refreshed = await client.refreshUsingToken(decryptSecret(org.qb_refresh_token, getQBKey()));
		const token = refreshed.getJson() as {
			access_token: string;
			refresh_token: string;
			expires_in: number;
		};
		await sdb.organization.update({
			where: { id: orgId },
			data: {
				qb_access_token: encryptSecret(token.access_token, getQBKey()),
				qb_refresh_token: encryptSecret(token.refresh_token, getQBKey()),
				qb_token_expires_at: new Date(Date.now() + token.expires_in * 1000),
			}
		});
		return { accessToken: token.access_token, realmId: readRealm(org.qb_realm_id) };

	}catch (err) {
		if (isAuthGrantExpired(err)) {
			// Refresh token is invalid — clear tokens so status returns disconnected.
			// Conditional on the token that failed: a reconnect that landed meanwhile
			// is kept, and only the one caller that clears it notifies.
			const { count } = await sdb.organization.updateMany({
				where: { id: orgId, qb_refresh_token: org.qb_refresh_token },
				data: {
					qb_access_token: null,
					qb_refresh_token: null,
					qb_token_expires_at: null,
				},
			});
			if (count > 0) await notifyQbDisconnected(orgId);
			throw new Error("QuickBooks authorization expired. Please reconnect.");
		}
		throw httpError(503, ErrorCodes.VALIDATION_ERROR, "QuickBooks temporarily unavailable, please retry.");
	}
}

export function getAuthUrl(orgId: string, userId: string): string {
	const client = makeOAuthClient();
	return client.authorizeUri({
		scope: [OAuthClient.scopes.Accounting],
		state: signQbOAuthState(orgId, userId),
	});
}

// The callback route is public; the signed state is the only thing tying it to an org.
export async function handleCallbackRequest(
	query: { state?: unknown; realmId?: unknown },
	fullUrl: string,
): Promise<"connected" | "error"> {
	const verified = typeof query.state === "string" ? verifyQbOAuthState(query.state) : null;
	if (!verified) {
		log.warn("QuickBooks callback refused: missing, expired or unsigned state");
		return "error";
	}
	// Without a realm the company-change guard would read the reconnect as a new company and
	// unlink every tax code.
	const realmId = typeof query.realmId === "string" ? query.realmId.trim() : "";
	if (!realmId) {
		log.warn({ orgId: verified.orgId }, "QuickBooks callback refused: missing realmId");
		return "error";
	}
	try {
		await handleCallback(fullUrl, verified.orgId, realmId);
		return "connected";
	} catch (err) {
		log.warn({ err }, "QuickBooks callback failed");
		return "error";
	}
}

export async function handleCallback(
	fullCallbackUrl: string,
	orgId: string,
	realmId: string,
): Promise<void> {
	// Public route, so no gate ran: refuse to store tokens for an org without the module.
	if (!(await isModuleOn(orgId, "quickbooks")))
		throw new Error("QuickBooks is not available for this organization");
	const client = makeOAuthClient();
	const authResponse = await client.createToken(fullCallbackUrl);
	const token = authResponse.getJson() as {
		access_token: string;
		refresh_token: string;
		expires_in: number;
	};
	const sdb = getScopedDb(orgId);
	const before = await sdb.organization.findUnique({
		where: { id: orgId },
		select: { qb_tax_codes_realm_id: true, qb_passthrough_tax_code_id: true },
	});
	const companyChanged = isDifferentCompany(before?.qb_tax_codes_realm_id ?? null, realmId);
	const unlinked = await sdb.$transaction(async (tx) => {
		await tx.organization.update({
			where: { id: orgId },
			data: {
				qb_realm_id: encryptSecret(realmId, getQBKey()),
				qb_realm_id_hash: realmHash(realmId),
				qb_access_token: encryptSecret(token.access_token, getQBKey()),
				qb_refresh_token: encryptSecret(token.refresh_token, getQBKey()),
				qb_token_expires_at: new Date(Date.now() + token.expires_in * 1000),
				qb_tax_codes_realm_id: realmId,
				...(companyChanged && { qb_passthrough_tax_code_id: null }),
			},
		});
		if (!companyChanged) return 0;
		// Explicit org filter: the scoped extension is not relied on inside the transaction client.
		const { count } = await tx.tax_group.updateMany({
			where: { organization_id: orgId, qb_tax_code_id: { not: null } },
			data: { qb_tax_code_id: null },
		});
		return count + (before?.qb_passthrough_tax_code_id ? 1 : 0);
	});
	await notifyTaxCodeNeeds(orgId, unlinked > 0);
}

export async function getValidToken(orgId: string): Promise<{ accessToken: string; realmId: string }> {
	const sdb = getScopedDb(orgId);
	const org = await sdb.organization.findUnique({
		where: { id: orgId },
		select: {
			qb_access_token: true,
			qb_refresh_token: true,
			qb_token_expires_at: true,
			qb_realm_id: true,
		},
	});

	if (!org?.qb_access_token || !org.qb_realm_id) {
		throw httpError(400, ErrorCodes.VALIDATION_ERROR, "QuickBooks not connected for this organization");
	}

	// Fast path: access token still valid for >5 minutes.
	const expiresAt = org.qb_token_expires_at?.getTime() ?? 0;
	if (expiresAt >= Date.now() + 5 * 60 * 1000) {
		return { accessToken: decryptSecret(org.qb_access_token, getQBKey()), realmId: readRealm(org.qb_realm_id) };
	}

	// Needs refresh — serialize per org so concurrent callers share ONE refresh
	// (Intuit rotates/invalidates the refresh token on first use; parallel
	// refreshes would otherwise make the losers fail and clear the connection).
	const existing = inFlightRefreshes.get(orgId);
	if (existing) return existing;

	const run = doRefresh(orgId).finally(() => {
		if (inFlightRefreshes.get(orgId) === run) {
			inFlightRefreshes.delete(orgId);
		}
	});
	inFlightRefreshes.set(orgId, run);
	return run;
}

export async function qbFetch(
	orgId: string,
	method: string,
	path: string,
	body?: unknown,
	opts?: { requestId?: string },
): Promise<unknown> {
	const { accessToken, realmId } = await getValidToken(orgId);
	const sep = path.includes("?") ? "&" : "?";
	let url = `${QB_BASE}/v3/company/${realmId}${path}${sep}minorversion=75`;
	// QB caches the response per requestid, so a retried write returns the first result instead of
	// creating a duplicate. Reads are already idempotent.
	if (opts?.requestId && method.toUpperCase() !== "GET") {
		url += `&requestid=${encodeURIComponent(opts.requestId)}`;
	}

	const res = await fetch(url, {
		method,
		headers: {
			Authorization: `Bearer ${accessToken}`,
			Accept: "application/json",
			"Content-Type": "application/json",
		},
		body: body !== undefined ? JSON.stringify(body) : undefined,
	});

	if (!res.ok) {
		const text = await res.text();
		throw new QbHttpError(method, path, res.status, text);
	}

	return res.json();
}

/** For binary responses (e.g. .../pdf) — qbFetch always parses via res.json(). */
export async function qbFetchBinary(orgId: string, path: string): Promise<Buffer> {
	const { accessToken, realmId } = await getValidToken(orgId);
	const sep = path.includes("?") ? "&" : "?";
	const url = `${QB_BASE}/v3/company/${realmId}${path}${sep}minorversion=75`;

	const res = await fetch(url, {
		headers: {
			Authorization: `Bearer ${accessToken}`,
			Accept: "application/pdf",
		},
	});

	if (!res.ok) {
		const text = await res.text();
		throw new Error(`QB GET ${path} → ${res.status}: ${text}`);
	}

	return Buffer.from(await res.arrayBuffer());
}

export async function isQBConnected(orgId: string): Promise<boolean> {
	const sdb = getScopedDb(orgId);
	const org = await sdb.organization.findUnique({
		where: { id: orgId },
		select: { qb_access_token: true },
	});
	return !!org?.qb_access_token;
}

export async function getQBStatus(
	orgId: string,
): Promise<{ connected: boolean; realmId: string | null }> {
	const sdb = getScopedDb(orgId);
	const org = await sdb.organization.findUnique({
		where: { id: orgId },
		select: { qb_realm_id: true, qb_access_token: true },
	});
	return {
		connected: !!(org?.qb_access_token && org.qb_realm_id),
		realmId: org?.qb_realm_id ? readRealm(org.qb_realm_id) : null,
	};
}

export async function disconnectOrg(orgId: string): Promise<void> {
	const sdb = getScopedDb(orgId);
	await sdb.organization.update({
		where: { id: orgId },
		data: {
			qb_realm_id: null,
			qb_realm_id_hash: null,
			qb_access_token: null,
			qb_refresh_token: null,
			qb_token_expires_at: null,
		},
	});
}

export async function getOrgRealmId(orgId: string): Promise<string> {
	const sdb = getScopedDb(orgId);
	const org = await sdb.organization.findUnique({
		where: {id: orgId},
		select: {qb_realm_id: true}
	});
	return org?.qb_realm_id ? readRealm(org.qb_realm_id) : "";
}