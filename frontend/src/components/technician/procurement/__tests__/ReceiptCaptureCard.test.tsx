import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReceiptCaptureCard from "../ReceiptCaptureCard";
import i18n from "../../../../i18n";
import type { FieldPurchase } from "../../../../types/fieldPurchases";

vi.mock("../../../../hooks/useFieldPurchases", () => ({
	useUploadReceipt: () => ({ mutateAsync: vi.fn(), isPending: false }),
	useRetryOcr: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("../../../ui/useToast", () => ({
	useToast: () => ({ success: vi.fn(), error: vi.fn() }),
}));
// Pulls the camera in; not what this file is about.
vi.mock("../ReceiptScanner", () => ({ default: () => null }));

const withPhoto = {
	id: "fp-1",
	receipt_image_url: "https://bucket/r.jpg",
	has_geo: false,
	captured_at: null,
	ocr_status: "skipped",
	ocr_line_count: null,
} as unknown as FieldPurchase;

const opener = () => screen.getByRole("button", { name: /open the receipt photo full screen/i });

describe("the receipt thumbnail", () => {
	it("is a button that names what it opens", () => {
		render(<ReceiptCaptureCard purchase={withPhoto} editable />);
		expect(opener()).toBeInTheDocument();
	});

	it("has a 44px target", () => {
		render(<ReceiptCaptureCard purchase={withPhoto} editable />);
		expect(opener()).toHaveClass("min-h-11");
	});

	it("opens the lightbox", async () => {
		render(<ReceiptCaptureCard purchase={withPhoto} editable />);
		expect(screen.queryByRole("dialog")).toBeNull();
		await userEvent.click(opener());
		expect(screen.getByRole("dialog", { name: /receipt photo/i })).toBeInTheDocument();
	});

	it("closes it again", async () => {
		render(<ReceiptCaptureCard purchase={withPhoto} editable />);
		await userEvent.click(opener());
		await userEvent.click(screen.getByRole("button", { name: /^close$/i }));
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("offers nothing to open before there is a photo", () => {
		render(
			<ReceiptCaptureCard
				purchase={
					{ ...withPhoto, receipt_image_url: null } as FieldPurchase
				}
				editable
			/>
		);
		expect(screen.queryByRole("button", { name: /full screen/i })).toBeNull();
	});
});

// A retake is a new document; the dispatch viewer resets the same way on a url
// change, and without it a corrected photo is served at the old angle.
describe("rotation across a replaced photo", () => {
	it("starts the new photo upright", async () => {
		const { rerender } = render(<ReceiptCaptureCard purchase={withPhoto} editable />);

		await userEvent.click(opener());
		await userEvent.click(screen.getByRole("button", { name: /rotate/i }));
		expect(
			screen.getByRole("img", { name: /receipt photo/i }).style.transform
		).toContain("rotate(90deg)");
		await userEvent.click(screen.getByRole("button", { name: /^close$/i }));

		rerender(
			<ReceiptCaptureCard
				purchase={
					{
						...withPhoto,
						receipt_image_url: "https://bucket/r2.jpg",
					} as FieldPurchase
				}
				editable
			/>
		);
		await userEvent.click(opener());
		expect(
			screen.getByRole("img", { name: /receipt photo/i }).style.transform
		).toContain("rotate(0deg)");
	});
});

describe("when the month's receipt scans are used up", () => {
	const raw = "RAW ENGLISH FROM THE SERVER";

	it("says why the receipt was not read, in the technician's own copy", () => {
		render(
			<ReceiptCaptureCard
				purchase={
					{ ...withPhoto, ocr_error: raw, ocr_error_code: "scans_used_up" } as FieldPurchase
				}
				editable
			/>
		);
		expect(screen.getByRole("status")).toHaveTextContent(/scans for this month are used up/i);
		expect(screen.queryByText(raw)).toBeNull();
	});

	it("says nothing for a plain skip (no reader configured)", () => {
		render(
			<ReceiptCaptureCard
				purchase={{ ...withPhoto, ocr_error: null, ocr_error_code: null } as FieldPurchase}
				editable
			/>
		);
		expect(screen.getByRole("status")).toBeEmptyDOMElement();
	});
});

describe("when the read failed", () => {
	const failed = (code: string | null, over: Record<string, unknown> = {}) =>
		({
			...withPhoto,
			ocr_status: "failed",
			ocr_error: "Textract could not read this receipt - enter it by hand",
			ocr_error_code: code,
			...over,
		}) as unknown as FieldPurchase;
	const retry = () => screen.queryByRole("button", { name: /try again/i });

	it.each([
		["too_large", /too large to read/i, false],
		["unsupported_image", /format can't be read/i, false],
		["not_configured", /let the office know/i, false],
		["unreadable", /couldn't make out the receipt/i, true],
		["stalled", /didn't finish/i, true],
		["apply_failed", /couldn't be saved/i, true],
	] as const)("%s says why and offers Try again only when it can work", (code, text, canRetry) => {
		render(<ReceiptCaptureCard purchase={failed(code)} editable />);
		expect(screen.getByRole("status")).toHaveTextContent(text);
		expect(retry() !== null).toBe(canRetry);
	});

	it("never shows the server's raw wording to the technician", () => {
		render(<ReceiptCaptureCard purchase={failed("unreadable")} editable />);
		expect(screen.queryByText(/Textract/)).toBeNull();
	});

	it("falls back to the generic copy, with Try again, for a row with no code", () => {
		render(<ReceiptCaptureCard purchase={failed(null)} editable />);
		expect(screen.getByRole("status")).toHaveTextContent(/couldn't read the receipt/i);
		expect(retry()).not.toBeNull();
	});
});

describe("while the read is pending", () => {
	const pending = (startedAgoMs: number, code: string | null) =>
		({
			...withPhoto,
			ocr_status: "pending",
			ocr_started_at: new Date(Date.now() - startedAgoMs).toISOString(),
			ocr_error_code: code,
		}) as unknown as FieldPurchase;

	it("says the reader is busy and still trying, without a warning", () => {
		render(<ReceiptCaptureCard purchase={pending(5_000, "provider_busy")} editable />);
		expect(screen.getByRole("status")).toHaveTextContent(/busy — still trying/i);
		expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
	});

	it("turns into the stalled copy with Try again once past the cutoff", () => {
		render(<ReceiptCaptureCard purchase={pending(10 * 60_000, "provider_busy")} editable />);
		expect(screen.getByRole("status")).toHaveTextContent(/didn't finish/i);
		expect(screen.getByRole("button", { name: /try again/i })).toBeInTheDocument();
	});
});

describe("review fixes", () => {
	it("still explains a used-up skip written before codes existed", () => {
		render(
			<ReceiptCaptureCard
				purchase={{ ...withPhoto, ocr_error: "legacy used up", ocr_error_code: null } as FieldPurchase}
				editable
			/>
		);
		expect(screen.getByRole("status")).toHaveTextContent(/scans for this month are used up/i);
	});

	it("says a saved-read failure without reading as an order to read", () => {
		render(
			<ReceiptCaptureCard
				purchase={{ ...withPhoto, ocr_status: "failed", ocr_error_code: "apply_failed" } as unknown as FieldPurchase}
				editable
			/>
		);
		expect(screen.getByRole("status")).toHaveTextContent(/^The receipt was read, but it couldn't be saved/);
	});

	it("writes grammatical Spanish for a photo too large", async () => {
		await i18n.changeLanguage("es");
		try {
			render(
				<ReceiptCaptureCard
					purchase={{ ...withPhoto, ocr_status: "failed", ocr_error_code: "too_large" } as unknown as FieldPurchase}
					editable
				/>
			);
			expect(screen.getByRole("status").textContent).not.toMatch(/de el /);
		} finally {
			await i18n.changeLanguage("en");
		}
	});

	it("says in Spanish that the reader keeps trying, not that the tech should", async () => {
		await i18n.changeLanguage("es");
		try {
			expect(i18n.t("capture.reason.busy")).not.toMatch(/(?<!se )sigue intentando/);
		} finally {
			await i18n.changeLanguage("en");
		}
	});
});
