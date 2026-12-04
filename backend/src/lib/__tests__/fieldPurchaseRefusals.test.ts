import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { matchRefusal, refusal, REFUSALS, type RefusalKey } from "../fieldPurchaseRefusals.js";

describe("refusal", () => {
	it("renders a template's English with its params", () => {
		expect(refusal("editLocked", { status: "approved" })).toBe(
			"A purchase in status approved can no longer be edited",
		);
	});

	it("renders a static refusal as written", () => {
		expect(refusal("notFound")).toBe("Field purchase not found");
	});
});

describe("matchRefusal", () => {
	it("recovers the key and params from a rendered message", () => {
		expect(matchRefusal("Verify every line before submitting (3 left)")).toEqual({
			key: "verifyLines",
			params: { count: "3" },
		});
	});

	it("treats any validation failure as `invalid`, keeping the detail", () => {
		expect(matchRefusal("Validation failed: unknown supplier")).toEqual({
			key: "invalid",
			params: { detail: "unknown supplier" },
		});
	});

	it("returns null for a message it does not know", () => {
		expect(matchRefusal("Something nobody wrote")).toBeNull();
	});

	it("round-trips every template", () => {
		for (const key of Object.keys(REFUSALS) as RefusalKey[]) {
			const names = [...REFUSALS[key].matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!);
			const params = Object.fromEntries(names.map((n) => [n, `v-${n}`]));
			expect(matchRefusal(refusal(key, params))).toEqual({ key, params });
		}
	});
});

// The technician's Spanish is keyed on these; the English must not drift apart.
describe("frontend copy", () => {
	it("en.json fpRefusal is word for word the server's English", () => {
		const path = fileURLToPath(new URL("../../../../frontend/src/i18n/en.json", import.meta.url));
		const en = JSON.parse(readFileSync(path, "utf8")) as { fpRefusal: Record<string, string> };
		expect(en.fpRefusal).toEqual(REFUSALS);
	});
});
