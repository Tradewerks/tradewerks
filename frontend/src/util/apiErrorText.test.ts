import { afterEach, describe, expect, it } from "vitest";
import i18n from "../i18n";
import { apiErrorText } from "./util";

describe("apiErrorText", () => {
	afterEach(() => i18n.changeLanguage("en"));

	it("keeps the API's message in English", () => {
		expect(apiErrorText({ code: "FORBIDDEN", message: "Only dispatchers can review corrections" })).toBe(
			"Only dispatchers can review corrections",
		);
	});

	it("translates fixed-meaning codes in Spanish", async () => {
		await i18n.changeLanguage("es");
		expect(apiErrorText({ code: "FORBIDDEN", message: "No" })).toBe("No tienes acceso a esto");
	});

	it.each(["RECEIPT_DUPLICATE", "OCR_STILL_READING", "OCR_READ_STALLED", "OCR_RETRY_FAILED"])(
		"translates the receipt refusal %s in Spanish",
		async (code) => {
			await i18n.changeLanguage("es");
			const text = apiErrorText({ code, message: "English from the server" });
			expect(text).not.toBe("English from the server");
			expect(text).toBe(i18n.t(`errors.${code}` as "errors.FORBIDDEN"));
		},
	);

	it("prefers a field-purchase refusal's own key over the generic code, in Spanish", async () => {
		await i18n.changeLanguage("es");
		const text = apiErrorText({
			code: "FORBIDDEN",
			message: "You can only edit your own field purchases",
			details: { i18n: { key: "notYoursEdit", params: {} } },
		});
		expect(text).toBe(i18n.t("fpRefusal.notYoursEdit"));
		expect(text).not.toBe(i18n.t("errors.FORBIDDEN"));
	});

	it("fills a refusal's params", async () => {
		await i18n.changeLanguage("es");
		const text = apiErrorText({
			code: "VALIDATION_ERROR",
			message: "Verify every line before submitting (2 left)",
			details: { i18n: { key: "verifyLines", params: { count: "2" } } },
		});
		expect(text).toContain("2");
		expect(text).not.toContain("Verify");
	});

	it("leaves English refusals exactly as the server wrote them", () => {
		expect(
			apiErrorText({
				code: "FORBIDDEN",
				message: "You can only edit your own field purchases",
				details: { i18n: { key: "notYoursEdit", params: {} } },
			}),
		).toBe("You can only edit your own field purchases");
	});

	it("ignores a refusal key the client has no copy for", async () => {
		await i18n.changeLanguage("es");
		expect(
			apiErrorText({
				code: "VALIDATION_ERROR",
				message: "Newer server text",
				details: { i18n: { key: "fromANewerServer", params: {} } },
			}),
		).toBe("Newer server text");
	});

	it("keeps the specific English message for codes without a key", async () => {
		await i18n.changeLanguage("es");
		expect(apiErrorText({ code: "VALIDATION_ERROR", message: "Quantity must be positive" })).toBe(
			"Quantity must be positive",
		);
	});
});
