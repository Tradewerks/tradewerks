import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { OcrBanner } from "./PurchaseReviewPanel";
import type { FieldPurchase } from "../../types/fieldPurchases";

const skipped = (ocr_error: string | null) =>
	({ ocr_status: "skipped", ocr_error, ocr_provider: "textract" }) as unknown as FieldPurchase;

describe("OcrBanner for a skipped read", () => {
	it("blames the missing reader when none is configured", () => {
		render(<OcrBanner purchase={skipped(null)} />);
		expect(screen.getByText(/no receipt reader is configured/)).toBeInTheDocument();
	});

	it("says the month's scans were used up when that is why", () => {
		render(<OcrBanner purchase={skipped("This month's receipt scans are used up.")} />);
		expect(
			screen.getByText(
				"Lines typed in by the technician — this month's receipt scans were used up."
			)
		).toBeInTheDocument();
		expect(screen.queryByText(/no receipt reader is configured/)).toBeNull();
	});
});

describe("OcrBanner reasons", () => {
	const row = (over: Record<string, unknown>) =>
		({ ocr_provider: "textract", ocr_error: null, ocr_error_code: null, ...over }) as unknown as FieldPurchase;

	it("keys a used-up skip on its code", () => {
		render(<OcrBanner purchase={row({ ocr_status: "skipped", ocr_error_code: "scans_used_up" })} />);
		expect(screen.getByText(/this month's receipt scans were used up/)).toBeInTheDocument();
	});

	it("leads a failure with the reason, keeping the raw detail after it", () => {
		render(
			<OcrBanner
				purchase={row({
					ocr_status: "failed",
					ocr_error_code: "unreadable",
					ocr_error: "Textract could not read this receipt - enter it by hand",
				})}
			/>
		);
		expect(screen.getByText(/Could not read the receipt — unreadable photo/)).toBeInTheDocument();
		expect(screen.getByText(/Textract could not read this receipt/)).toBeInTheDocument();
	});

	it("says a busy reader is retrying while the read is pending", () => {
		render(<OcrBanner purchase={row({ ocr_status: "pending", ocr_error_code: "provider_busy" })} />);
		expect(screen.getByText("Reading the receipt… (reader busy, retrying)")).toBeInTheDocument();
	});

	it("keeps today's wording for a failure with no code", () => {
		render(<OcrBanner purchase={row({ ocr_status: "failed", ocr_error: "provider 503" })} />);
		expect(screen.getByText("Could not read the receipt: provider 503")).toBeInTheDocument();
	});
});
