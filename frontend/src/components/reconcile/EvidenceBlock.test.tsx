import { MemoryRouter } from "react-router-dom";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { ReconcileLineRow } from "../../api/inventory";
import EvidenceBlock from "./EvidenceBlock";

let linesData: { lines: ReconcileLineRow[]; total: number } = { lines: [], total: 0 };

vi.mock("../../hooks/useInventory", () => ({
	useReconcileLinesQuery: () => ({ data: linesData, isLoading: false, isError: false }),
}));

vi.mock("../../hooks/usePermission", () => ({
	useAnyPermission: () => true,
	usePermission: () => true,
}));

function line(n: number, value: number): ReconcileLineRow {
	return {
		entity: "invoice",
		line_id: `l-${n}`,
		document_id: `doc-${n}`,
		parent_id: null,
		document_number: String(1000 + n),
		document_title: null,
		client_name: `Client ${n}`,
		occurred_at: "2026-11-12T12:00:00.000Z",
		name: "FOIL TAPE",
		quantity: 1,
		unit_price: value,
		value,
	};
}

function renderBlock() {
	return render(
		<MemoryRouter>
			<EvidenceBlock lineQuery={{ name: "FOIL TAPE" }} />
		</MemoryRouter>
	);
}

describe("EvidenceBlock", () => {
	beforeEach(() => {
		linesData = { lines: [], total: 0 };
	});

	test("summarises the three highest-value lines and expands to all of them", async () => {
		const values = [10, 180, 64, 5, 120, 30];
		linesData = { lines: values.map((v, i) => line(i + 1, v)), total: 6 };
		const user = userEvent.setup();
		renderBlock();

		const summary = screen.getByRole("list", { name: "Top lines by value" });
		const items = within(summary).getAllByRole("listitem");
		expect(items).toHaveLength(3);
		expect(items[0]).toHaveTextContent("Invoice #1002");
		expect(items[1]).toHaveTextContent("Invoice #1005");
		expect(items[2]).toHaveTextContent("Invoice #1003");
		expect(screen.queryByText("Invoice #1004")).not.toBeInTheDocument();

		// The count sits by the heading and the rest continue the list, with what they add up to.
		expect(screen.getByText("Top 3 of 6 lines")).toBeInTheDocument();
		const more = screen.getByRole("button", { name: /Show all 6 lines/ });
		expect(more).toHaveTextContent("3 more worth $45.00");

		await user.click(more);
		// Same list, lengthened in place: no swapped-in table to scroll sideways.
		expect(screen.queryByRole("table")).not.toBeInTheDocument();
		const all = screen.getByRole("list", { name: "All lines by value" });
		expect(within(all).getAllByRole("listitem")).toHaveLength(6);
		expect(within(all).getByText("Invoice #1004")).toBeInTheDocument();
		expect(screen.getByText("All 6 lines")).toBeInTheDocument();

		await user.click(screen.getByRole("button", { name: /Show top 3 only/ }));
		expect(screen.getByRole("list", { name: "Top lines by value" })).toBeInTheDocument();
	});

	test("up to five lines are all shown, with no toggle to hide one or two", () => {
		linesData = { lines: [10, 180, 64, 5, 120].map((v, i) => line(i + 1, v)), total: 5 };
		renderBlock();

		const list = screen.getByRole("list", { name: "All lines by value" });
		expect(within(list).getAllByRole("listitem")).toHaveLength(5);
		expect(screen.getByText("5 lines")).toBeInTheDocument();
		expect(screen.queryByRole("button", { name: /Show all/ })).not.toBeInTheDocument();
	});

	test("with no lines, says so and offers no toggle", () => {
		renderBlock();
		expect(
			screen.getByText("No live document bills this part right now.")
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: /Show all/ })
		).not.toBeInTheDocument();
	});
});
