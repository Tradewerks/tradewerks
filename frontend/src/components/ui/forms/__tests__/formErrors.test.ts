import { describe, it, expect } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";
import { serverFieldErrors } from "../formErrors";

const axios400 = (data: unknown) =>
	new AxiosError("Request failed with status code 400", "ERR_BAD_REQUEST", undefined, undefined, {
		status: 400,
		statusText: "Bad Request",
		headers: {},
		config: { headers: new AxiosHeaders() },
		data,
	});

describe("serverFieldErrors", () => {
	it("reads error.fields from an axios 400, filling the root key", () => {
		const err = axios400({
			success: false,
			data: null,
			error: {
				code: "VALIDATION_ERROR",
				message: "Validation failed: …",
				fields: { name: "Required", "lines.1.qty": "Must be positive" },
			},
		});
		expect(serverFieldErrors(err)).toEqual({
			name: "Required",
			"lines.1.qty": "Must be positive",
			lines: "Must be positive",
		});
	});

	it("returns {} when the response has no fields", () => {
		expect(
			serverFieldErrors(axios400({ error: { code: "VALIDATION_ERROR", message: "x" } })),
		).toEqual({});
	});

	it("returns {} for non-axios errors and junk", () => {
		expect(serverFieldErrors(new Error("boom"))).toEqual({});
		expect(serverFieldErrors(undefined)).toEqual({});
		expect(serverFieldErrors({ response: { data: { error: { fields: { a: "b" } } } } })).toEqual(
			{},
		);
	});

	it("skips non-string messages", () => {
		const err = axios400({ error: { fields: { a: 1, b: "Required" } } });
		expect(serverFieldErrors(err)).toEqual({ b: "Required" });
	});
});
