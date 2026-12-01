import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import PurchaseReviewPanel from "../PurchaseReviewPanel";
import type { FieldPurchase } from "../../../types/fieldPurchases";

const purchaseQuery = vi.fn();
const linkMutate = vi.fn();
const reviewMutateAsync = vi.fn();
const idle = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false };
const modalProps = vi.fn();

vi.mock("../../../hooks/useFieldPurchases", () => ({
	useFieldPurchase: (...a: unknown[]) => purchaseQuery(...a),
	useReviewFieldPurchase: () => ({ ...idle, mutateAsync: reviewMutateAsync }),
	useDecidePreauth: () => idle,
	useSecondSignoff: () => idle,
	useSettleRefund: () => idle,
	useLinkSupplier: () => ({ ...idle, mutate: linkMutate }),
	useAssignLineJob: () => idle,
	useCaptureLocation: () => ({ data: undefined, isLoading: false }),
}));
vi.mock("../../../hooks/useQuickbooks", () => ({
	useQBStatusQuery: () => ({ data: { connected: false } }),
	usePushFieldPurchaseToQBMutation: () => idle,
}));
vi.mock("../../suppliers/SupplierFormModal", () => ({
	default: (props: Record<string, unknown>) => {
		modalProps(props);
		return null;
	},
}));
vi.mock("../../../hooks/useSuppliers", () => ({
	useSuppliers: () => ({
		data: [
			{ id: "s-fer", name: "Ferguson", account_number: null },
			{ id: "s-ferx", name: "Ferguson Supply Co", account_number: null },
			{ id: "s-gr", name: "Grainger", account_number: null, phone: "1-555-555-0188" },
		],
	}),
}));
vi.mock("../../../hooks/usePermission", () => ({ usePermission: () => false }));
vi.mock("../../ui/useToast", () => ({
	useToast: () => Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }),
}));
vi.mock("../ReceiptViewer", () => ({ default: () => <div /> }));
vi.mock("../PurchaseTimeline", () => ({ default: () => <div /> }));

const make = (over: Partial<FieldPurchase> = {}): FieldPurchase =>
	({
		id: "fp-1",
		kind: "purchase",
		status: "pending_review",
		vendor_name: "Ferguson",
		supplier_id: null,
		supplier: null,
		receipt_number: "R-100",
		subtotal: "75.73",
		tax_amount: "4.27",
		total: "80.00",
		purchased_at: "2026-08-31T15:00:00.000Z",
		submitted_at: "2026-08-31T16:00:00.000Z",
		created_at: "2026-08-31T15:00:00.000Z",
		receipt_image_url: "https://bucket/r.jpg",
		ocr_status: "succeeded",
		ocr_field_confidence: {},
		ocr_field_flags: null,
		ocr_field_review: {},
		flags: [],
		technician: { id: "t1", name: "Tom" },
		allocations: [],
		lines: [
			{
				id: "l1",
				description: "Compressor",
				product_code: "AB-123",
				match_source: "vendor_sku",
				quantity: "1",
				unit_price: "75.73",
				line_total: "75.73",
				ocr_confidence: "0.9",
				verified_at: "2026-08-31T15:30:00.000Z",
				disposition: "receive",
				inventory_item_id: "i1",
				inventory_item: { id: "i1", name: "Compressor 3T" },
			},
			{
				id: "l2",
				description: "Loose thing",
				product_code: null,
				match_source: null,
				quantity: "1",
				unit_price: "1.00",
				line_total: "1.00",
				ocr_confidence: "0.9",
				verified_at: "2026-08-31T15:30:00.000Z",
				disposition: "non_stock",
				inventory_item_id: null,
				inventory_item: null,
			},
		],
		...over,
	}) as unknown as FieldPurchase;

const renderPanel = (p: FieldPurchase) => {
	purchaseQuery.mockReturnValue({
		data: { purchase: p, events: [], grant: null },
		isLoading: false,
		isError: false,
		isFetching: false,
		refetch: vi.fn(),
	});
	return render(
		<MemoryRouter>
			<PurchaseReviewPanel purchaseId="fp-1" onDecided={vi.fn()} />
		</MemoryRouter>
	);
};

const REASON = "Link a supplier to approve";
const approveBtn = () => screen.getByRole("button", { name: /^Approve$/ });

beforeEach(() => {
	purchaseQuery.mockReset();
	linkMutate.mockReset();
	reviewMutateAsync.mockReset();
	modalProps.mockReset();
});

describe("PurchaseReviewPanel supplier gate", () => {
	it("supplier search pre-fills vendor_name", () => {
		renderPanel(make({ vendor_name: "Acme Parts" }));
		expect(screen.getByRole("textbox", { name: "Link supplier" })).toHaveValue("Acme Parts");
	});

	it("exact-name supplier is top option with one-click link", async () => {
		renderPanel(make({ vendor_name: "Ferguson" }));
		await userEvent.click(screen.getByRole("textbox", { name: "Link supplier" }));
		const top = document.querySelector('div[class*="z-[6000]"] button');
		expect(top).toHaveTextContent(/^Ferguson$/);
		expect(screen.queryByText(/\+ Create supplier/)).toBeNull();
		await userEvent.click(top!);
		expect(linkMutate).toHaveBeenCalledWith({ id: "fp-1", supplierId: "s-fer" }, expect.anything());
	});

	it("exact-name match also offers a single Link button", async () => {
		renderPanel(make({ vendor_name: "Ferguson" }));
		await userEvent.click(screen.getByRole("button", { name: "Link Ferguson" }));
		expect(linkMutate).toHaveBeenCalledWith({ id: "fp-1", supplierId: "s-fer" }, expect.anything());
	});

	it("create supplier pre-fills name", async () => {
		renderPanel(make({ vendor_name: "Acme Parts" }));
		await userEvent.click(screen.getByRole("textbox", { name: "Link supplier" }));
		await userEvent.click(screen.getByText(/\+ Create supplier "Acme Parts"/));
		const last = modalProps.mock.calls.at(-1)![0] as Record<string, unknown>;
		expect(last.isOpen).toBe(true);
		expect(last.initialName).toBe("Acme Parts");
	});

	it("approve disabled with the reason when no supplier; enabled once linked", () => {
		const { unmount } = renderPanel(make());
		expect(approveBtn()).toBeDisabled();
		expect(screen.getByText(REASON)).toBeInTheDocument();
		unmount();
		renderPanel(make({ supplier_id: "s-fer", supplier: { id: "s-fer", name: "Ferguson" } as never }));
		expect(approveBtn()).toBeEnabled();
		expect(screen.queryByText(REASON)).toBeNull();
	});

	it("the reason is a link that opens and focuses the supplier search", async () => {
		renderPanel(make());
		const reason = screen.getByRole("button", { name: REASON });
		expect(reason.closest("#supplier-required-reason")).not.toBeNull();
		expect(approveBtn()).toHaveAttribute(
			"aria-describedby",
			expect.stringContaining("supplier-required-reason"),
		);
		await userEvent.click(reason);
		const search = screen.getByRole("textbox", { name: "Link supplier" });
		expect(search).toHaveFocus();
		// Focus opens the suggestion list.
		expect(document.querySelector('div[class*="z-[6000]"]')).not.toBeNull();
	});

	it("the reason reopens the picker when the panel showed a linked supplier", async () => {
		reviewMutateAsync.mockRejectedValue({
			isAxiosError: true,
			response: { data: { error: { code: "SUPPLIER_REQUIRED", message: REASON } } },
		});
		renderPanel(make({ supplier_id: "s-fer", supplier: { id: "s-fer", name: "Ferguson" } as never }));
		expect(screen.queryByRole("textbox", { name: "Link supplier" })).toBeNull();
		await userEvent.click(approveBtn());
		await userEvent.click(await screen.findByRole("button", { name: REASON }));
		expect(screen.getByRole("textbox", { name: "Link supplier" })).toHaveFocus();
	});

	it("strips the store number from the pre-filled search and finds the supplier", async () => {
		renderPanel(make({ vendor_name: "FERGUSON #418" }));
		expect(screen.getByRole("textbox", { name: "Link supplier" })).toHaveValue("FERGUSON");
		expect(screen.getByRole("button", { name: "Link Ferguson" })).toBeInTheDocument();
		await userEvent.click(screen.getByRole("textbox", { name: "Link supplier" }));
		expect(screen.queryByText(/\+ Create supplier/)).toBeNull();
	});

	it("a query holding a supplier's whole name lists it, with Create last", async () => {
		renderPanel(make({ vendor_name: "Ferguson Plumbing #12" }));
		const search = screen.getByRole("textbox", { name: "Link supplier" });
		expect(search).toHaveValue("Ferguson Plumbing");
		await userEvent.click(search);
		const options = Array.from(
			document.querySelectorAll('div[class*="z-[6000]"] button'),
			(b) => b.textContent
		);
		expect(options).toEqual(["Ferguson", '+ Create supplier "Ferguson Plumbing"']);
	});

	it("Create leads when no supplier matches", async () => {
		renderPanel(make({ vendor_name: "Acme Parts" }));
		await userEvent.click(screen.getByRole("textbox", { name: "Link supplier" }));
		const first = document.querySelector('div[class*="z-[6000]"] button');
		expect(first).toHaveTextContent('+ Create supplier "Acme Parts"');
	});

	it("create supplier pre-fills the receipt's phone", async () => {
		renderPanel(make({ vendor_name: "Acme Parts", vendor_phone: "(555) 010-0199" }));
		await userEvent.click(screen.getByRole("textbox", { name: "Link supplier" }));
		await userEvent.click(screen.getByText(/\+ Create supplier "Acme Parts"/));
		const last = modalProps.mock.calls.at(-1)![0] as Record<string, unknown>;
		expect(last.initialPhone).toBe("(555) 010-0199");
	});

	it("a supplier holding the receipt's phone leads the list, and Create leaves the phone out", async () => {
		renderPanel(make({ vendor_name: "Acme Parts", vendor_phone: "(555) 555-0188" }));
		await userEvent.click(screen.getByRole("textbox", { name: "Link supplier" }));
		const options = Array.from(
			document.querySelectorAll('div[class*="z-[6000]"] button'),
			(b) => b.textContent
		);
		expect(options[0]).toContain("Grainger");
		expect(options[0]).toContain("Phone matches the receipt");
		expect(options.at(-1)).toBe('+ Create supplier "Acme Parts"');
		await userEvent.click(screen.getByText(/\+ Create supplier "Acme Parts"/));
		const last = modalProps.mock.calls.at(-1)![0] as Record<string, unknown>;
		expect(last.initialPhone).toBeUndefined();
	});

	it("the reason keeps the list open when the search already had focus", async () => {
		renderPanel(make());
		const search = screen.getByRole("textbox", { name: "Link supplier" });
		await userEvent.click(search);
		// Pressing the reason blurs the search, whose delayed close must not win.
		await userEvent.click(screen.getByRole("button", { name: REASON }));
		expect(search).toHaveFocus();
		await new Promise((r) => setTimeout(r, 200));
		expect(document.querySelector('div[class*="z-[6000]"]')).not.toBeNull();
	});

	it("a scroll after the reason opens the list does not close it", async () => {
		renderPanel(make());
		await userEvent.click(screen.getByRole("button", { name: REASON }));
		window.dispatchEvent(new Event("scroll"));
		await new Promise((r) => setTimeout(r, 0));
		expect(document.querySelector('div[class*="z-[6000]"]')).not.toBeNull();
	});

	it("refund purchase approve not gated", () => {
		renderPanel(make({ kind: "refund" }));
		expect(approveBtn()).toBeEnabled();
		expect(screen.queryByText(REASON)).toBeNull();
	});

	it("lines show match tags; unlinked lines show none", () => {
		renderPanel(make());
		const rows = screen.getAllByRole("row").slice(1);
		expect(within(rows[0]!).getByText("Matched by code")).toBeInTheDocument();
		expect(within(rows[0]!).getByText("AB-123")).toBeInTheDocument();
		expect(within(rows[1]!).queryByText("Matched by code")).toBeNull();
		expect(within(rows[1]!).queryByText("Manual")).toBeNull();
	});

	it("the tag sits on the code line, not after the description", () => {
		renderPanel(make());
		const row = screen.getAllByRole("row")[1]!;
		const codeLine = within(row).getByText("AB-123").parentElement!;
		expect(within(codeLine).getByText("Matched by code")).toBeInTheDocument();
		const description = within(row).getByText("Compressor");
		expect(within(description).queryByText("Matched by code")).toBeNull();
	});

	it("a manual pick without a code keeps its tag after the description", () => {
		const base = make();
		renderPanel(
			make({
				lines: [
					{
						...base.lines[1]!,
						match_source: "manual",
						inventory_item_id: "i2",
						inventory_item: { id: "i2", name: "Thing" } as never,
					},
				],
			})
		);
		const row = screen.getAllByRole("row")[1]!;
		expect(within(within(row).getByText(/Loose thing/)).getByText("Manual")).toBeInTheDocument();
	});

	it("a code match the technician rejected reads as rejected", () => {
		const base = make();
		renderPanel(
			make({
				lines: [
					{
						...base.lines[0]!,
						match_source: "declined",
						inventory_item_id: null,
						inventory_item: null,
					},
				],
			})
		);
		const tag = screen.getByText("Match rejected");
		expect(tag).toHaveAttribute(
			"title",
			"The technician said the code match was the wrong item"
		);
		expect(within(screen.getByText("AB-123").parentElement!).getByText("Match rejected")).toBe(
			tag
		);
	});

	it("SUPPLIER_REQUIRED server error shows the same reason", async () => {
		reviewMutateAsync.mockRejectedValue({
			isAxiosError: true,
			response: { data: { error: { code: "SUPPLIER_REQUIRED", message: REASON } } },
		});
		// Panel believes a supplier is linked (unlinked elsewhere in the meantime).
		renderPanel(make({ supplier_id: "s-fer", supplier: { id: "s-fer", name: "Ferguson" } as never }));
		expect(screen.queryByText(REASON)).toBeNull();
		await userEvent.click(approveBtn());
		expect(await screen.findByText(REASON)).toBeInTheDocument();
	});
});
