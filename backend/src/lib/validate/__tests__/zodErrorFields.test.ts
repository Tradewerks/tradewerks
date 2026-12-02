import { describe, it, expect, vi } from "vitest";
import type { Response } from "express";
import { z } from "zod";
import { formatZodError, zodErrorFields, zodErrorResult } from "../shared.js";
import { createErrorResponse, sendResultErr } from "../../../types/responses.js";
import { documentErrorResponse } from "../../documentErrorResponse.js";

const schema = z.object({
	name: z.string().min(1, "Required"),
	lines: z.array(z.object({ qty: z.number().positive("Must be positive") })),
});

const zodErr = (input: unknown) => {
	const r = schema.safeParse(input);
	if (r.success) throw new Error("expected a failure");
	return r.error;
};

const fakeRes = () => {
	const res = { status: vi.fn(), json: vi.fn() };
	res.status.mockReturnValue(res);
	return res as unknown as Response & typeof res;
};

describe("zodErrorFields", () => {
	it("keys each message by its dotted path, first message wins", () => {
		const e = zodErr({ name: "", lines: [{ qty: 1 }, { qty: -1 }] });
		expect(zodErrorFields(e)).toEqual({ name: "Required", "lines.1.qty": "Must be positive" });
	});

	it("leaves pathless issues to the message", () => {
		const e = z
			.object({ a: z.number() })
			.refine(() => false, "Whole-object problem")
			.safeParse({ a: 1 }).error!;
		expect(zodErrorFields(e)).toEqual({});
	});
});

describe("validation 400 carries error.fields", () => {
	it("sendResultErr forwards fields from a zodErrorResult", () => {
		const e = zodErr({ name: "", lines: [] });
		const res = fakeRes();
		sendResultErr(res, zodErrorResult(e));
		expect(res.status).toHaveBeenCalledWith(400);
		const body = res.json.mock.calls[0][0];
		expect(body.error.code).toBe("VALIDATION_ERROR");
		expect(body.error.fields).toEqual({ name: "Required" });
		expect(body.error.message).toBe(formatZodError(e));
	});

	it("keeps a controller's own message byte-identical", () => {
		const e = zodErr({ name: "", lines: [] });
		const message = `Validation failed: ${e.issues.map((i) => i.message).join(", ")}`;
		const res = fakeRes();
		sendResultErr(res, zodErrorResult(e, message));
		expect(res.json.mock.calls[0][0].error.message).toBe("Validation failed: Required");
	});

	it("omits fields entirely when there are none (string err, empty map)", () => {
		const res = fakeRes();
		sendResultErr(res, "Bad thing");
		expect(res.json.mock.calls[0][0].error).not.toHaveProperty("fields");
		expect(createErrorResponse("X", "m", undefined, undefined, {}).error).not.toHaveProperty(
			"fields",
		);
	});

	it("documentErrorResponse forwards fields on its 422", () => {
		const out = documentErrorResponse({ err: "Validation failed", fields: { name: "Required" } });
		expect(out.status).toBe(422);
		expect(out.body.error?.fields).toEqual({ name: "Required" });
	});
});
