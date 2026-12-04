import { describe, expect, it, vi } from "vitest";

vi.mock("../../db.js", async () => ({
	db: (await import("./harness.js")).createFakeDb(),
	generateJobNumber: vi.fn(),
	generateQuoteNumber: vi.fn(),
	generateInvoiceNumber: vi.fn(),
	generateProjectNumber: vi.fn(),
	SECRET_FIELD_OMIT: {},
}));
const retry = vi.hoisted(() => vi.fn());
const review = vi.hoisted(() => vi.fn());
vi.mock("../../controllers/fieldPurchasesController.js", async (orig) => ({
	...(await orig<typeof import("../../controllers/fieldPurchasesController.js")>()),
	retryOcr: retry,
	reviewPurchase: review,
}));

import router from "../fieldPurchases.js";
import {
	READ_STALLED,
	RETRY_READ_FAILED,
	SCANS_USED_UP,
	STILL_READING,
	SUPPLIER_REQUIRED,
} from "../../controllers/fieldPurchasesController.js";
import { callRoute } from "./harness.js";

const user = { uid: "tech-1", role: "admin", organization_id: "org-1", permissions: null };

describe("POST /field-purchases/:id/ocr/retry — receipt scan meter", () => {
	it("answers 429 QUOTA_EXCEEDED when the month's scans are used up, like the AI meter", async () => {
		retry.mockResolvedValue({ err: SCANS_USED_UP });
		const r = await callRoute(router, "post", "/:id/ocr/retry", {
			user,
			params: { id: "fp-1" },
		});
		expect(r.status).toBe(429);
		expect(r.body.error).toMatchObject({ code: "QUOTA_EXCEEDED", message: SCANS_USED_UP });
	});

	it.each([
		[STILL_READING, "OCR_STILL_READING"],
		["This receipt is already being read", "OCR_STILL_READING"],
		[READ_STALLED, "OCR_READ_STALLED"],
		[RETRY_READ_FAILED, "OCR_RETRY_FAILED"],
		["This receipt image has already been submitted (Dana)", "RECEIPT_DUPLICATE"],
	])("answers 400 with its own code for %s, so a Spanish client can translate it", async (err, code) => {
		retry.mockResolvedValue({ err });
		const r = await callRoute(router, "post", "/:id/ocr/retry", {
			user,
			params: { id: "fp-1" },
		});
		expect(r.status).toBe(400);
		expect(r.body.error).toEqual({ code, message: err });
	});

	it("still answers 400 for other refusals", async () => {
		retry.mockResolvedValue({ err: "This purchase has no receipt image to read" });
		const r = await callRoute(router, "post", "/:id/ocr/retry", {
			user,
			params: { id: "fp-1" },
		});
		expect(r.status).toBe(400);
		expect(r.body.error.code).toBe("VALIDATION_ERROR");
	});
});

describe("POST /field-purchases/:id/review — supplier gate", () => {
	it("answers 400 SUPPLIER_REQUIRED so the client can tell it from a bad payload", async () => {
		review.mockResolvedValue({ err: SUPPLIER_REQUIRED });
		const r = await callRoute(router, "post", "/:id/review", {
			user,
			params: { id: "fp-1" },
			body: { decision: "approve" },
		});
		expect(r.status).toBe(400);
		expect(r.body.error).toEqual({
			code: "SUPPLIER_REQUIRED",
			message: "Link a supplier to approve",
		});
	});
});

describe("refusals carry an i18n key for the technician's language", () => {
	it("adds details.i18n for a known refusal, leaving status and code alone", async () => {
		retry.mockResolvedValue({ err: "You can only edit your own field purchases" });
		const r = await callRoute(router, "post", "/:id/ocr/retry", { user, params: { id: "fp-1" } });
		expect(r.status).toBe(403);
		expect(r.body.error.code).toBe("FORBIDDEN");
		expect(r.body.error.details).toEqual({ i18n: { key: "notYoursEdit", params: {} } });
	});

	it("carries params a template names", async () => {
		retry.mockResolvedValue({ err: "Verify every line before submitting (2 left)" });
		const r = await callRoute(router, "post", "/:id/ocr/retry", { user, params: { id: "fp-1" } });
		expect(r.body.error.details).toEqual({ i18n: { key: "verifyLines", params: { count: "2" } } });
	});

	it("keys the used-up refusal too, beside its QUOTA_EXCEEDED code", async () => {
		retry.mockResolvedValue({ err: SCANS_USED_UP });
		const r = await callRoute(router, "post", "/:id/ocr/retry", { user, params: { id: "fp-1" } });
		expect(r.body.error.details).toEqual({ i18n: { key: "scansUsedUp", params: {} } });
	});

	it("adds nothing for a message it does not know", async () => {
		retry.mockResolvedValue({ err: "Something nobody wrote" });
		const r = await callRoute(router, "post", "/:id/ocr/retry", { user, params: { id: "fp-1" } });
		expect(r.body.error.details).toBeUndefined();
	});
});
