// The scoped db returns null for another org's supplier or tax group, so these mock that null.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { db } from "../../db.js";
import { createPurchase, updatePurchase } from "../purchasesController.js";

vi.mock("../../db.js", () => {
	const $extends = vi.fn();
	const mockDb = {
		purchase: { findFirst: vi.fn() },
		supplier: { findFirst: vi.fn() },
		tax_group: { findFirst: vi.fn() },
		$transaction: vi.fn(),
		$extends,
	};
	$extends.mockReturnValue(mockDb);
	return { db: mockDb, generatePurchaseNumber: vi.fn() };
});

vi.mock("../../lib/context.js", async () => {
	const { db } = await import("../../db.js");
	return { getScopedDb: () => db, getUserContext: vi.fn() };
});

const ORG = "org-1";
const SUPPLIER = "00000000-0000-4000-8000-000000000001";
const TAX_GROUP = "00000000-0000-4000-8000-000000000002";

const createBody = {
	vendor_name: "Ferguson",
	supplier_id: SUPPLIER,
	tax_group_id: TAX_GROUP,
	lines: [{ description: "Capacitor", quantity: 1, unit_price: 10 }],
};
const updateBody = { vendor_name: "Ferguson", supplier_id: SUPPLIER, tax_group_id: TAX_GROUP };

beforeEach(() => {
	vi.clearAllMocks();
	vi.mocked(db.supplier.findFirst).mockResolvedValue({ id: SUPPLIER } as never);
	vi.mocked(db.tax_group.findFirst).mockResolvedValue({ id: TAX_GROUP } as never);
	vi.mocked(db.purchase.findFirst).mockResolvedValue({ id: "po-1", status: "draft" } as never);
});

describe("purchases reject another org's supplier or tax group", () => {
	it("create: unknown supplier", async () => {
		vi.mocked(db.supplier.findFirst).mockResolvedValue(null);
		const r = await createPurchase(ORG, createBody);
		expect(r.err).toBe("Validation failed: unknown supplier");
		expect(db.supplier.findFirst).toHaveBeenCalledWith(
			expect.objectContaining({ where: { id: SUPPLIER } }),
		);
		expect(db.$transaction).not.toHaveBeenCalled();
	});

	it("create: unknown tax group", async () => {
		vi.mocked(db.tax_group.findFirst).mockResolvedValue(null);
		const r = await createPurchase(ORG, createBody);
		expect(r.err).toBe("Validation failed: unknown tax group");
		expect(db.$transaction).not.toHaveBeenCalled();
	});

	it("update: unknown tax group", async () => {
		vi.mocked(db.tax_group.findFirst).mockResolvedValue(null);
		const r = await updatePurchase(ORG, "po-1", updateBody);
		expect(r.err).toBe("Validation failed: unknown tax group");
		expect(db.tax_group.findFirst).toHaveBeenCalledWith(
			expect.objectContaining({ where: { id: TAX_GROUP } }),
		);
		expect(db.$transaction).not.toHaveBeenCalled();
	});

	it("create: null tax group skips the lookup", async () => {
		vi.mocked(db.$transaction).mockRejectedValue(new Error("stop"));
		await createPurchase(ORG, { ...createBody, tax_group_id: null });
		expect(db.tax_group.findFirst).not.toHaveBeenCalled();
		expect(db.$transaction).toHaveBeenCalled();
	});
});
