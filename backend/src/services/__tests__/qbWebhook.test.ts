import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import type { Request, Response } from "express";

process.env.QB_TOKEN_ENCRYPTION_KEY = "0".repeat(64);
process.env.QB_WEBHOOK_VERIFIER_TOKEN = "verifier";

const { findFirst, isQBConnected, logExternalSync, handleInboundPaymentEvent } =
	vi.hoisted(() => ({
		findFirst: vi.fn(),
		isQBConnected: vi.fn(),
		logExternalSync: vi.fn(),
		handleInboundPaymentEvent: vi.fn(),
	}));

vi.mock("../../db.js", () => ({ db: { organization: { findFirst } } }));
vi.mock("../entitlementService.js", () => ({
	isModuleOn: vi.fn().mockResolvedValue(true),
}));
vi.mock("../qb/qbSyncLog.js", () => ({ logExternalSync }));
vi.mock("../qb/qbPayments.js", () => ({ handleInboundPaymentEvent }));
vi.mock("../quickbooksService.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("../quickbooksService.js")>()),
	isQBConnected,
}));

import { handleQBWebhook } from "../qb/qbWebhook.js";
import { realmHash } from "../quickbooksService.js";

// "r" is not a hex digit, so the raw realm can never appear inside a hash.
const REALM = "realm-raw-123";

const send = async (realmId: unknown) => {
	const body = {
		eventNotifications: [
			{
				realmId,
				dataChangeEvent: {
					entities: [
						{ name: "Payment", id: "p1", operation: "Create" },
					],
				},
			},
		],
	};
	const rawBody = Buffer.from(JSON.stringify(body));
	const signature = crypto
		.createHmac("sha256", "verifier")
		.update(rawBody)
		.digest("base64");
	const req = {
		rawBody,
		body,
		header: () => signature,
	} as unknown as Request;
	const res = { sendStatus: vi.fn() } as unknown as Response;
	await handleQBWebhook(req, res);
	return res;
};

beforeEach(() => {
	vi.clearAllMocks();
	isQBConnected.mockResolvedValue(true);
});

describe("QuickBooks webhook realm lookup", () => {
	it("finds the org by realm hash and hands it the plain realm", async () => {
		findFirst.mockResolvedValue({ id: "org1" });
		await send(REALM);
		await vi.waitFor(() =>
			expect(handleInboundPaymentEvent).toHaveBeenCalled(),
		);

		expect(findFirst).toHaveBeenCalledWith({
			where: { qb_realm_id_hash: realmHash(REALM) },
		});
		expect(handleInboundPaymentEvent).toHaveBeenCalledWith(
			"org1",
			REALM,
			"p1",
			"Create",
		);
	});

	it.each([
		["no org", null, true, "webhook_skipped_no_org"],
		["disconnected", { id: "org1" }, false, "webhook_skipped_disconnected"],
	])(
		"logs the skip (%s) without the raw realm",
		async (_label, org, connected, action) => {
			findFirst.mockResolvedValue(org);
			isQBConnected.mockResolvedValue(connected);
			await send(REALM);
			await vi.waitFor(() => expect(logExternalSync).toHaveBeenCalled());

			expect(logExternalSync).toHaveBeenCalledWith(
				expect.objectContaining({
					action,
					external_id: realmHash(REALM),
				}),
			);
			expect(JSON.stringify(logExternalSync.mock.calls)).not.toContain(
				REALM,
			);
			expect(handleInboundPaymentEvent).not.toHaveBeenCalled();
		},
	);

	it("skips a non-string realmId without a lookup", async () => {
		const res = await send({ $ne: null });
		await new Promise((r) => setImmediate(r));

		expect(res.sendStatus).toHaveBeenCalledWith(200);
		expect(findFirst).not.toHaveBeenCalled();
		expect(handleInboundPaymentEvent).not.toHaveBeenCalled();
	});
});
