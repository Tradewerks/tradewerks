import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PurchaseHistoryTable from "../PurchaseHistoryTable";
import { supplierKey } from "../../../../lib/suppliers";
import type { PaidCostReceipt } from "../../../../types/inventory";

const receipt = (over: Partial<PaidCostReceipt>): PaidCostReceipt => ({
	at: "2026-03-01T12:00:00.000Z",
	unitCost: 10,
	qty: 2,
	unit: "each",
	batchNumber: null,
	supplierId: null,
	supplierName: null,
	source: "stock",
	fieldPurchaseId: null,
	technicianName: null,
	...over,
});

const renderTable = (
	receipts: PaidCostReceipt[],
	filterKey: string | null = null,
	focusKey: string | null = null,
) =>
	render(
		<MemoryRouter>
			<PurchaseHistoryTable receipts={receipts} focusKey={focusKey} filterKey={filterKey} />
		</MemoryRouter>,
	);

describe("PurchaseHistoryTable field rows", () => {
	it("field rows show Field tag, tech name, and link to the purchase detail", () => {
		renderTable([
			receipt({
				source: "field_purchase",
				fieldPurchaseId: "fp-1",
				technicianName: "Dana Reyes",
				supplierId: "s1",
				supplierName: "Ferguson",
			}),
		]);
		expect(screen.getByText("Field")).toBeInTheDocument();
		expect(screen.getByText("Dana Reyes")).toBeInTheDocument();
		expect(screen.getByRole("link", { name: "View field purchase by Dana Reyes" })).toHaveAttribute("href", "/dispatch/purchases?tab=field_purchases&purchase=fp-1");
	});

	it("field row without a purchase id shows the tag but no link", () => {
		renderTable([
			receipt({ source: "field_purchase", fieldPurchaseId: null, technicianName: "Dana Reyes" }),
		]);
		expect(screen.getByText("Field")).toBeInTheDocument();
		expect(screen.queryByRole("link")).not.toBeInTheDocument();
	});

	it("vendor_name fallback renders tertiary italic, not Unrecorded", () => {
		renderTable([
			receipt({ source: "field_purchase", fieldPurchaseId: "fp-2", supplierName: "Corner Hardware" }),
		]);
		const cell = screen.getByText("Corner Hardware");
		expect(cell.closest("td")).toHaveClass("italic", "text-text-tertiary");
		expect(screen.queryByText("Unrecorded")).not.toBeInTheDocument();
	});

	it("a legacy lot's free-text supplier name (no id) keeps primary styling", () => {
		renderTable([receipt({ source: "stock", supplierId: null, supplierName: "Old Lot Vendor" })]);
		const cell = screen.getByText("Old Lot Vendor").closest("td");
		expect(cell).toHaveClass("text-text-primary");
		expect(cell).not.toHaveClass("italic");
	});

	it("stock rows are unchanged", () => {
		renderTable([
			receipt({ supplierId: "s1", supplierName: "Grainger" }),
			receipt({ at: "2026-02-01T12:00:00.000Z" }),
		]);
		expect(screen.queryByText("Field")).not.toBeInTheDocument();
		expect(screen.queryByRole("link")).not.toBeInTheDocument();
		expect(screen.getByText("Grainger").closest("td")).toHaveClass("text-text-primary");
		expect(screen.getByText("Unrecorded").closest("td")).toHaveClass("italic");
	});

	it("the supplier focus highlights field rows like stock rows", () => {
		renderTable(
			[
				receipt({
					source: "field_purchase",
					fieldPurchaseId: "fp-4",
					technicianName: "Dana Reyes",
					supplierId: "s1",
					supplierName: "Ferguson",
				}),
				receipt({ supplierId: "s1", supplierName: "Ferguson", at: "2026-02-01T12:00:00.000Z" }),
				receipt({ supplierId: "s2", supplierName: "Grainger", at: "2026-01-01T12:00:00.000Z" }),
			],
			null,
			supplierKey("s1", "Ferguson"),
		);
		const rows = screen.getAllByText("Ferguson").map((el) => el.closest("tr"));
		expect(rows).toHaveLength(2);
		expect(rows[0]).toHaveTextContent("Field");
		for (const row of rows) expect(row).toHaveClass("bg-surface-raised");
		expect(screen.getByText("Grainger").closest("tr")).not.toHaveClass("bg-surface-raised");
	});

	it("a field row known only by its receipt vendor name highlights on that name", () => {
		renderTable(
			[
				receipt({ source: "field_purchase", fieldPurchaseId: "fp-5", supplierName: "Corner Hardware" }),
				receipt({ supplierId: "s2", supplierName: "Grainger" }),
			],
			null,
			supplierKey(null, "Corner Hardware"),
		);
		expect(screen.getByText("Corner Hardware").closest("tr")).toHaveClass("bg-surface-raised");
		expect(screen.getByText("Grainger").closest("tr")).not.toHaveClass("bg-surface-raised");
	});

	it("supplier filter still filters field rows", () => {
		renderTable(
			[
				receipt({
					source: "field_purchase",
					fieldPurchaseId: "fp-3",
					technicianName: "Dana Reyes",
					supplierName: "Corner Hardware",
				}),
				receipt({ supplierId: "s1", supplierName: "Grainger" }),
			],
			supplierKey(null, "Corner Hardware"),
		);
		expect(screen.getByText("Dana Reyes")).toBeInTheDocument();
		expect(screen.queryByText("Grainger")).not.toBeInTheDocument();
	});
});
